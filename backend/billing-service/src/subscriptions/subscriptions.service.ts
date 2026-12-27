import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  InvoiceStatus,
  Prisma,
  Subscription,
  SubscriptionStatus,
} from '@prisma/client';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { Paginated } from '../common/dto/paginated.type';
import {
  CUSTOMER_SUMMARY,
  customerMatches,
  PLAN_SUMMARY,
} from '../common/linked-entities';
import { processEach, summarize } from '../common/process-each';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { addDays, firstPeriod, startOfDay } from './billing-period';
import { CancelSubscriptionDto } from './dto/cancel-subscription.dto';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { SubscriptionsQueryDto } from './dto/subscriptions-query.dto';
import {
  BILLED_STATUSES,
  SubscriptionBillingService,
} from './subscription-billing.service';
import { SubscriptionRecoveryService } from './subscription-recovery.service';
import { SubscriptionReplacementService } from './subscription-replacement.service';
import { SubscriptionStatusService } from './subscription-status.service';
import { hasStarted, isTrialPeriod } from './subscription-trial';
import { discountFrom } from './discount-dates';
import {
  assertBillable,
  type PeriodPrice,
  priceOf,
  TERMS,
  withWaitingChange,
} from './subscription-terms';
import { LIVE_STATUSES, liveContract } from './live-statuses';

export type SubscriptionView = LinkedSubscription & {
  /** Recorded in advance: not billed nor counted until its start date. */
  isUpcoming: boolean;
  /** What the current period costs, or the first paid one, without VAT. */
  price: PeriodPrice;
  /** What the next one will cost. Null when the subscription will not renew. */
  nextPrice: PeriodPrice | null;
};

const SUBSCRIPTION_LINKS = {
  customer: CUSTOMER_SUMMARY,
  plan: PLAN_SUMMARY,
  discounts: TERMS.discounts,
  changes: { ...TERMS.changes, include: { plan: PLAN_SUMMARY } },
} satisfies Prisma.SubscriptionInclude;

type LinkedSubscription = Prisma.SubscriptionGetPayload<{
  include: typeof SUBSCRIPTION_LINKS;
}>;

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly subscriptionBilling: SubscriptionBillingService,
    private readonly subscriptionRecovery: SubscriptionRecoveryService,
    private readonly subscriptionReplacement: SubscriptionReplacementService,
    private readonly subscriptionStatus: SubscriptionStatusService,
  ) {}

  async create(dto: CreateSubscriptionDto): Promise<Subscription> {
    const tenantId = this.tenantContext.getTenantId();
    this.logger.debug(
      `create subscription customerId=${dto.customerId} planId=${dto.planId} tenantId=${tenantId}`,
    );

    const customer = await this.prisma.customer.findFirst({
      where: {
        id: dto.customerId,
        tenantId,
      },
    });

    if (!customer) {
      throw new BadRequestException('Invalid customerId');
    }

    const plan = await this.prisma.plan.findFirst({
      where: {
        id: dto.planId,
        tenantId,
        active: true,
        deletedAt: null,
      },
    });

    if (!plan) {
      throw new BadRequestException('Invalid or inactive planId');
    }

    const startDate = startOfDay(
      dto.startDate ? new Date(dto.startDate) : new Date(),
    );

    if (Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('Invalid startDate');
    }

    const currentPeriodStart = startDate;
    // With a trial, the first period is the trial itself. It is not billed: the
    // renewal job opens and bills the first paid period when it ends.
    const trialEnd =
      plan.trialDays > 0 ? addDays(startDate, plan.trialDays) : null;
    const currentPeriodEnd =
      trialEnd ??
      firstPeriod(
        {
          intervalSnapshot: plan.interval,
          intervalCountSnapshot: plan.intervalCount,
        },
        currentPeriodStart,
      ).periodEnd;

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await lockTenant(tx, tenantId);
        const anonymized = await tx.customer.count({
          where: { id: customer.id, anonymizedAt: { not: null } },
        });

        if (anonymized > 0) {
          throw new ConflictException('This customer was anonymized');
        }

        const replaced = await this.subscriptionReplacement.confirm(
          tx,
          { customerId: customer.id, productId: plan.productId },
          dto.replacementConfirmation,
        );

        const created = await tx.subscription.create({
          data: {
            tenantId,
            customerId: customer.id,
            planId: plan.id,
            productId: plan.productId,
            status: SubscriptionStatus.ACTIVE,
            cancelAtPeriodEnd: dto.cancelAtPeriodEnd ?? false,
            amountSnapshot: plan.amount,
            quantity: dto.quantity ?? 1,
            currencySnapshot: plan.currency,
            intervalSnapshot: plan.interval,
            intervalCountSnapshot: plan.intervalCount,
            startDate,
            currentPeriodStart,
            currentPeriodEnd,
            trialEnd,
          },
        });

        const discount =
          dto.discount &&
          discountFrom(created, dto.discount, trialEnd ?? startDate);
        assertBillable(
          priceOf(
            { ...created, discounts: discount ? [discount] : [] },
            trialEnd ?? startDate,
          ),
        );

        if (discount) {
          await tx.subscriptionDiscount.create({
            data: {
              ...discount,
              tenantId,
              subscriptionId: created.id,
              createdByUserId: this.tenantContext.getActorUserId(),
            },
          });
        }

        await this.subscriptionReplacement.close(tx, replaced, created.id);
        await this.subscriptionBilling.issueInvoiceForCurrentPeriod(
          tx,
          created,
        );
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.SubscriptionCreated,
            entityType: AuditLogEntityType.Subscription,
            entityId: created.id,
            metadata: {
              customerId: created.customerId,
              planId: created.planId,
              amountSnapshot: created.amountSnapshot,
              quantity: created.quantity,
              discountRate: discount?.rate ?? null,
              discountAmount: discount?.amount ?? null,
              currencySnapshot: created.currencySnapshot,
              intervalSnapshot: created.intervalSnapshot,
              intervalCountSnapshot: created.intervalCountSnapshot,
              cancelAtPeriodEnd: created.cancelAtPeriodEnd,
              trialEnd: created.trialEnd?.toISOString() ?? null,
            },
          },
        ]);

        return created;
      });

      this.logger.log(
        `created subscription id=${created.id} customerId=${created.customerId} planId=${created.planId} tenantId=${tenantId}`,
      );

      return created;
    } catch (e: unknown) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002') {
          throw new ConflictException(
            'Customer already has a live subscription to this product',
          );
        }

        if (e.code === 'P2003') {
          throw new BadRequestException('Invalid customerId or planId');
        }
      }

      throw e;
    }
  }

  async findAll(
    query: SubscriptionsQueryDto,
  ): Promise<Paginated<SubscriptionView>> {
    const tenantId = this.tenantContext.getTenantId();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const skip = (page - 1) * pageSize;

    this.logger.debug(
      `list subscriptions tenantId=${tenantId} page=${page} pageSize=${pageSize} status=${query.status?.join() ?? ''} customerId=${query.customerId ?? ''} planId=${query.planId ?? ''}`,
    );

    const where: Prisma.SubscriptionWhereInput = {
      tenantId,
      ...(query.status ? { status: { in: query.status } } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.planId ? { planId: query.planId } : {}),
      ...(query.search ? subscriptionMatches(query.search) : {}),
    };

    const [total, data] = await this.prisma.$transaction([
      this.prisma.subscription.count({ where }),
      this.prisma.subscription.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: pageSize,
        include: SUBSCRIPTION_LINKS,
      }),
    ]);

    const totalPages = Math.ceil(total / pageSize);

    return {
      data: data.map((subscription) => this.toView(subscription)),
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  async findOne(id: number): Promise<SubscriptionView> {
    const tenantId = this.tenantContext.getTenantId();

    this.logger.debug(`get subscription id=${id} tenantId=${tenantId}`);

    const subscription = await this.prisma.subscription.findFirst({
      where: {
        id,
        tenantId,
      },
      include: SUBSCRIPTION_LINKS,
    });

    if (!subscription) {
      throw new NotFoundException(`Subscription with id=${id} not found`);
    }

    return this.toView(subscription);
  }

  /** All those of a customer, the most recent first. */
  async findByCustomer(customerId: number): Promise<SubscriptionView[]> {
    const subscriptions = await this.prisma.subscription.findMany({
      where: { customerId, tenantId: this.tenantContext.getTenantId() },
      include: SUBSCRIPTION_LINKS,
      orderBy: { id: 'desc' },
    });

    return subscriptions.map((subscription) => this.toView(subscription));
  }

  private toView(subscription: LinkedSubscription): SubscriptionView {
    const nextStart = subscription.currentPeriodEnd;
    const nextPrice = priceOf(withWaitingChange(subscription), nextStart);
    const willRenew =
      BILLED_STATUSES.includes(subscription.status) &&
      !subscription.cancelAtPeriodEnd &&
      !subscription.isReplaced;

    return {
      ...subscription,
      // Those that are over, or were replaced before their first period.
      discounts: subscription.discounts.filter(
        ({ startsAt, endsAt }) =>
          !endsAt ||
          (endsAt > startsAt && endsAt > subscription.currentPeriodStart),
      ),
      price: isTrialPeriod(subscription)
        ? priceOf(subscription, nextStart)
        : priceOf(subscription, subscription.currentPeriodStart),
      nextPrice: willRenew ? nextPrice : null,
      // Nothing is left to decide once it has ended.
      isReplaced:
        subscription.isReplaced && LIVE_STATUSES.includes(subscription.status),
      isUpcoming: !hasStarted(subscription),
    };
  }

  async cancel(id: number, dto: CancelSubscriptionDto): Promise<Subscription> {
    const tenantId = this.tenantContext.getTenantId();
    this.logger.debug(`cancel subscription id=${id} tenantId=${tenantId}`);

    const cancelAtPeriodEnd = dto.cancelAtPeriodEnd ?? true;
    const subscription = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const existing = await tx.subscription.findFirst({
        where: { id, tenantId },
      });

      if (!existing) {
        throw new NotFoundException(`Subscription with id=${id} not found`);
      }

      if (
        existing.status === SubscriptionStatus.CANCELED ||
        existing.status === SubscriptionStatus.EXPIRED
      ) {
        return existing;
      }

      const now = new Date();

      if (cancelAtPeriodEnd) {
        await this.scheduleCancellation(tx, existing, now);
      } else {
        await this.cancelNow(tx, existing, now);
      }

      return tx.subscription.findUniqueOrThrow({ where: { id } });
    });

    this.logger.log(
      `canceled subscription id=${id} tenantId=${tenantId} cancelAtPeriodEnd=${cancelAtPeriodEnd}`,
    );

    return subscription;
  }

  private async scheduleCancellation(
    tx: Prisma.TransactionClient,
    { id, status, cancelAtPeriodEnd }: Subscription,
    now: Date,
  ): Promise<void> {
    if (!BILLED_STATUSES.includes(status)) {
      throw new BadRequestException(
        'A suspended subscription can only be canceled immediately',
      );
    }

    const isCanceledByCustomer = this.tenantContext.isCustomer();

    // The decision of the company stays its own: the customer cannot undo it.
    if (isCanceledByCustomer && cancelAtPeriodEnd) {
      return;
    }

    await tx.subscription.update({
      where: { id },
      data: { cancelAtPeriodEnd: true, canceledAt: now, isCanceledByCustomer },
    });
    await this.auditLogs.recordIn(tx, [
      {
        action: AuditLogAction.SubscriptionCanceled,
        entityType: AuditLogEntityType.Subscription,
        entityId: id,
        metadata: {
          cancelAtPeriodEnd: true,
          statusBefore: status,
          statusAfter: status,
        },
      },
    ]);
  }

  private async cancelNow(
    tx: Prisma.TransactionClient,
    { id, status }: Subscription,
    now: Date,
  ): Promise<void> {
    await this.subscriptionStatus.change(tx, [id], {
      where: { status },
      data: {
        status: SubscriptionStatus.CANCELED,
        cancelAtPeriodEnd: false,
        canceledAt: now,
        endedAt: now,
      },
      action: AuditLogAction.SubscriptionCanceled,
      effectiveAt: now,
      metadata: { cancelAtPeriodEnd: false },
    });
  }

  /** The subscription renews again, as long as its last period is not over. */
  async undoCancellation(id: number): Promise<SubscriptionView> {
    const tenantId = this.tenantContext.getTenantId();

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const existing = await tx.subscription.findFirst({
        where: { id, tenantId },
      });

      if (!existing) {
        throw new NotFoundException(`Subscription with id=${id} not found`);
      }

      const { status, cancelAtPeriodEnd, currentPeriodEnd } = existing;

      if (!LIVE_STATUSES.includes(status)) {
        throw new ConflictException(
          'An ended subscription cannot be renewed. Create a new one.',
        );
      }

      // Already undone: the same request sent twice.
      if (!cancelAtPeriodEnd) {
        return;
      }

      if (this.tenantContext.isCustomer() && !existing.isCanceledByCustomer) {
        throw new ConflictException(
          'Only the company can change this cancellation',
        );
      }

      if (currentPeriodEnd <= new Date()) {
        throw new ConflictException(
          'The last period of this subscription is over. Create a new one.',
        );
      }

      await tx.subscription.update({
        where: { id },
        data: {
          cancelAtPeriodEnd: false,
          canceledAt: null,
          isCanceledByCustomer: false,
        },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.SubscriptionCancellationUndone,
          entityType: AuditLogEntityType.Subscription,
          entityId: id,
          metadata: { statusBefore: status, statusAfter: status },
        },
      ]);
    });

    return this.findOne(id);
  }

  /**
   * The decision of an admin on a replaced subscription that goes on: it is
   * billed again. The other one has to be canceled first if it is to the same
   * product.
   */
  async keep(id: number): Promise<SubscriptionView> {
    const tenantId = this.tenantContext.getTenantId();

    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const existing = await tx.subscription.findFirst({
        where: { id, tenantId },
      });

      if (!existing) {
        throw new NotFoundException(`Subscription with id=${id} not found`);
      }

      const { status, isReplaced } = existing;

      if (!LIVE_STATUSES.includes(status)) {
        throw new ConflictException('An ended subscription cannot be kept');
      }

      // Already kept: the same request sent twice.
      if (!isReplaced) {
        return;
      }

      const other = await tx.subscription.findFirst({
        where: { ...liveContract(tenantId, existing), isReplaced: false },
        select: { id: true },
      });

      if (other) {
        throw new ConflictException(
          `Subscription #${other.id} is to the same product. Cancel it immediately first.`,
        );
      }

      await tx.subscription.update({
        where: { id },
        data: { isReplaced: false },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.SubscriptionKept,
          entityType: AuditLogEntityType.Subscription,
          entityId: id,
          metadata: { statusBefore: status, statusAfter: status },
        },
      ]);
    });

    return this.findOne(id);
  }

  /**
   * Ends the subscriptions that were set not to renew and whose last period is
   * over. Unpaid invoices do not keep one alive, and are still due afterwards.
   */
  async runExpireEndedSubscriptionsJob(): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();
    const status = LIVE_STATUSES;
    const renewalStopped = {
      tenantId,
      status: { in: status },
      cancelAtPeriodEnd: true,
    };

    const scanned = await this.prisma.subscription.count({
      where: renewalStopped,
    });
    const ended = await this.prisma.subscription.findMany({
      where: { ...renewalStopped, currentPeriodEnd: { lt: new Date() } },
      select: { id: true, currentPeriodEnd: true },
      orderBy: { currentPeriodEnd: 'asc' },
    });

    const result = await processEach(
      ended,
      'subscription expiration',
      this.logger,
      ({ id, currentPeriodEnd }) =>
        this.prisma.$transaction(async (tx) => {
          await lockTenant(tx, tenantId);
          const changed = await this.subscriptionStatus.change(tx, [id], {
            where: { status, cancelAtPeriodEnd: true, currentPeriodEnd },
            data: {
              status: SubscriptionStatus.EXPIRED,
              // The date the service ended, however late the job runs.
              endedAt: currentPeriodEnd,
            },
            action: AuditLogAction.SubscriptionExpired,
            effectiveAt: currentPeriodEnd,
          });

          return changed > 0;
        }),
    );

    return summarize(
      'expire ended subscriptions',
      scanned,
      result,
      this.logger,
    );
  }

  /**
   * Synchronizes ACTIVE / PAST_DUE with the unpaid overdue invoices. It never
   * suspends a subscription, nor resumes one.
   */
  async updatePastDueSubscriptions(): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();
    const scanned = await this.prisma.subscription.count({
      where: { tenantId, status: { in: BILLED_STATUSES } },
    });

    const pastDue = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const hasOverdueDebt = {
        invoices: {
          some: {
            status: InvoiceStatus.OVERDUE,
            amountPaid: { lt: this.prisma.invoice.fields.amountDue },
          },
        },
      };
      const candidates = await tx.subscription.findMany({
        where: {
          tenantId,
          status: SubscriptionStatus.ACTIVE,
          ...hasOverdueDebt,
        },
        select: { id: true },
      });

      return this.subscriptionStatus.change(
        tx,
        candidates.map(({ id }) => id),
        {
          where: { status: SubscriptionStatus.ACTIVE, ...hasOverdueDebt },
          data: { status: SubscriptionStatus.PAST_DUE },
          action: AuditLogAction.SubscriptionPastDue,
          effectiveAt: new Date(),
        },
      );
    });
    const recovered = await this.subscriptionRecovery.recoverAllSettled();

    return summarize(
      'update past due subscriptions',
      scanned,
      { updated: pastDue + recovered.updated, failed: recovered.failed },
      this.logger,
    );
  }
}

function subscriptionMatches(search: string): Prisma.SubscriptionWhereInput {
  const contains = { contains: search, mode: 'insensitive' } as const;
  const id = /^#?(\d{1,9})$/.exec(search)?.[1];

  return {
    OR: [
      { customer: customerMatches(search) },
      { plan: { OR: [{ name: contains }, { code: contains }] } },
      ...(id ? [{ id: Number(id) }] : []),
    ],
  };
}
