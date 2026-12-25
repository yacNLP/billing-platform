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
import { processEach, summarize } from '../common/process-each';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { addDays, firstPeriod } from './billing-period';
import { CancelSubscriptionDto } from './dto/cancel-subscription.dto';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { SubscriptionsQueryDto } from './dto/subscriptions-query.dto';
import { findReplacedSubscriptionIds } from './replaced-subscriptions';
import {
  BILLED_STATUSES,
  SubscriptionBillingService,
} from './subscription-billing.service';
import { SubscriptionRecoveryService } from './subscription-recovery.service';
import { SubscriptionReplacementService } from './subscription-replacement.service';
import { SubscriptionStatusService } from './subscription-status.service';

/** `isReplaced`: a newer subscription exists, so it is neither billed nor renewed. */
export type SubscriptionView = Subscription & { isReplaced: boolean };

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

    const startDate = dto.startDate ? new Date(dto.startDate) : new Date();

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
        const replaced = await this.subscriptionReplacement.confirm(
          tx,
          customer.id,
          dto.replacementConfirmation,
        );

        const created = await tx.subscription.create({
          data: {
            tenantId,
            customerId: customer.id,
            planId: plan.id,
            status: SubscriptionStatus.ACTIVE,
            cancelAtPeriodEnd: dto.cancelAtPeriodEnd ?? false,
            amountSnapshot: plan.amount,
            currencySnapshot: plan.currency,
            intervalSnapshot: plan.interval,
            intervalCountSnapshot: plan.intervalCount,
            startDate,
            currentPeriodStart,
            currentPeriodEnd,
            trialEnd,
          },
        });

        await this.subscriptionReplacement.close(tx, replaced, created.id);
        await this.subscriptionBilling.issueInvoiceForCurrentPeriod(
          tx,
          created,
        );

        return created;
      });

      this.logger.log(
        `created subscription id=${created.id} customerId=${created.customerId} planId=${created.planId} tenantId=${tenantId}`,
      );
      await this.auditLogs.record({
        action: AuditLogAction.SubscriptionCreated,
        entityType: AuditLogEntityType.Subscription,
        entityId: created.id,
        metadata: {
          customerId: created.customerId,
          planId: created.planId,
          amountSnapshot: created.amountSnapshot,
          currencySnapshot: created.currencySnapshot,
          intervalSnapshot: created.intervalSnapshot,
          intervalCountSnapshot: created.intervalCountSnapshot,
          cancelAtPeriodEnd: created.cancelAtPeriodEnd,
          trialEnd: created.trialEnd?.toISOString() ?? null,
        },
      });

      return created;
    } catch (e: unknown) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2002') {
          throw new ConflictException(
            'Customer already has an active subscription',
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
      `list subscriptions tenantId=${tenantId} page=${page} pageSize=${pageSize} status=${query.status ?? ''} customerId=${query.customerId ?? ''} planId=${query.planId ?? ''}`,
    );

    const where: Prisma.SubscriptionWhereInput = {
      tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.planId ? { planId: query.planId } : {}),
    };

    const [total, data] = await this.prisma.$transaction([
      this.prisma.subscription.count({ where }),
      this.prisma.subscription.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
    ]);

    const totalPages = Math.ceil(total / pageSize);

    return {
      data: await this.withReplaced(data),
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
    });

    if (!subscription) {
      throw new NotFoundException(`Subscription with id=${id} not found`);
    }

    const [view] = await this.withReplaced([subscription]);
    return view;
  }

  private async withReplaced(
    subscriptions: Subscription[],
  ): Promise<SubscriptionView[]> {
    const replacedIds = new Set(
      await findReplacedSubscriptionIds(
        this.prisma,
        this.tenantContext.getTenantId(),
      ),
    );

    return subscriptions.map((subscription) => ({
      ...subscription,
      isReplaced: replacedIds.has(subscription.id),
    }));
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
    { id, status }: Subscription,
    now: Date,
  ): Promise<void> {
    if (!BILLED_STATUSES.includes(status)) {
      throw new BadRequestException(
        'A suspended subscription can only be canceled immediately',
      );
    }

    await tx.subscription.update({
      where: { id },
      data: { cancelAtPeriodEnd: true, canceledAt: now },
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
    { id, status, currentPeriodStart }: Subscription,
    now: Date,
  ): Promise<void> {
    if (now < currentPeriodStart) {
      throw new BadRequestException(
        'Cannot immediately cancel a subscription before it starts',
      );
    }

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

  /**
   * Ends the subscriptions that were set not to renew and whose last period is
   * over. Unpaid invoices do not keep one alive, and are still due afterwards.
   */
  async runExpireEndedSubscriptionsJob(): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();
    const status = [...BILLED_STATUSES, SubscriptionStatus.SUSPENDED];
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
