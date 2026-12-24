import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  BillingInterval,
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
import { BatchResult, processEach } from '../common/process-each';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { nextInvoiceNumber } from '../invoices/invoice-number';
import { PrismaService } from '../prisma.service';
import { DEFAULT_PAYMENT_TERMS_DAYS } from '../tenant-settings/payment-terms';
import { CancelSubscriptionDto } from './dto/cancel-subscription.dto';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { SubscriptionsQueryDto } from './dto/subscriptions-query.dto';
import {
  closedAsReplaced,
  SubscriptionRecoveryService,
} from './subscription-recovery.service';
import { isTrialPeriod } from './subscription-trial';

// Keeps a wrong start date, years in the past, from billing hundreds of periods
// at once.
const MAX_PERIODS_PER_RUN = 12;

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly subscriptionRecovery: SubscriptionRecoveryService,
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

    const existingActiveSubscription = await this.prisma.subscription.findFirst(
      {
        select: { id: true },
        where: {
          tenantId,
          customerId: dto.customerId,
          status: SubscriptionStatus.ACTIVE,
        },
      },
    );

    if (existingActiveSubscription) {
      throw new ConflictException(
        'Customer already has an active subscription',
      );
    }

    const startDate = dto.startDate ? new Date(dto.startDate) : new Date();

    if (Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('Invalid startDate');
    }

    const currentPeriodStart = startDate;
    // With a trial, the first period is the trial itself. It is not billed: the
    // renewal job opens and bills the first paid period when it ends.
    const trialEnd =
      plan.trialDays > 0 ? this.addDays(startDate, plan.trialDays) : null;
    const currentPeriodEnd =
      trialEnd ??
      this.computeCurrentPeriodEnd(
        currentPeriodStart,
        plan.interval,
        plan.intervalCount,
      );

    if (currentPeriodEnd <= currentPeriodStart) {
      throw new BadRequestException('currentPeriodEnd must be after startDate');
    }

    try {
      const { created, replaced } = await this.prisma.$transaction(
        async (tx) => {
          await lockTenant(tx, tenantId);

          // A new subscription replaces the past due ones for good. Otherwise
          // paying the old debt later would bring them back and bill them.
          const replaced = await tx.subscription.findMany({
            where: {
              tenantId,
              customerId: customer.id,
              status: SubscriptionStatus.PAST_DUE,
            },
            select: { id: true },
          });
          await tx.subscription.updateMany({
            where: { tenantId, id: { in: replaced.map(({ id }) => id) } },
            data: closedAsReplaced(new Date()),
          });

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

          await this.ensureIssuedInvoiceForCurrentPeriod(tx, created);

          return { created, replaced };
        },
      );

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

      for (const { id } of replaced) {
        await this.auditLogs.record({
          action: AuditLogAction.SubscriptionCanceled,
          entityType: AuditLogEntityType.Subscription,
          entityId: id,
          metadata: {
            statusBefore: SubscriptionStatus.PAST_DUE,
            statusAfter: SubscriptionStatus.CANCELED,
            reason: 'replaced',
            replacedBy: created.id,
          },
        });
      }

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
  ): Promise<Paginated<Subscription>> {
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
      data,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  async findOne(id: number): Promise<Subscription> {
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

    return subscription;
  }

  async cancel(id: number, dto: CancelSubscriptionDto): Promise<Subscription> {
    const tenantId = this.tenantContext.getTenantId();
    this.logger.debug(`cancel subscription id=${id} tenantId=${tenantId}`);

    const existing = await this.prisma.subscription.findFirst({
      where: {
        id,
        tenantId,
      },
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

    const cancelAtPeriodEnd = dto.cancelAtPeriodEnd ?? true;
    const now = new Date();

    if (cancelAtPeriodEnd && existing.status !== SubscriptionStatus.ACTIVE) {
      throw new BadRequestException(
        'Only active subscriptions can be scheduled for cancellation',
      );
    }

    if (!cancelAtPeriodEnd && now < existing.currentPeriodStart) {
      throw new BadRequestException(
        'Cannot immediately cancel a subscription before it starts',
      );
    }

    const result = await this.prisma.subscription.updateMany({
      where: {
        id: existing.id,
        tenantId,
        status: existing.status,
      },
      data: cancelAtPeriodEnd
        ? { cancelAtPeriodEnd: true, canceledAt: now }
        : {
            status: SubscriptionStatus.CANCELED,
            cancelAtPeriodEnd: false,
            canceledAt: now,
            endedAt: now,
          },
    });

    if (result.count === 0) {
      throw new ConflictException(
        'Subscription was updated by another operation. Reload it and try again.',
      );
    }

    const updated = await this.findOne(existing.id);

    this.logger.log(
      `canceled subscription id=${updated.id} tenantId=${tenantId} cancelAtPeriodEnd=${cancelAtPeriodEnd}`,
    );
    await this.auditLogs.record({
      action: AuditLogAction.SubscriptionCanceled,
      entityType: AuditLogEntityType.Subscription,
      entityId: updated.id,
      metadata: {
        cancelAtPeriodEnd,
        statusBefore: existing.status,
        statusAfter: updated.status,
      },
    });

    return updated;
  }

  /**
   * Ends the subscriptions that were set not to renew and whose last period is
   * over. Unpaid invoices do not keep one alive, and are still due afterwards.
   */
  async runExpireEndedSubscriptionsJob(): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();
    const renewalStopped = {
      tenantId,
      status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE] },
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
      async ({ id, currentPeriodEnd }) => {
        const { count } = await this.prisma.subscription.updateMany({
          where: { ...renewalStopped, id, currentPeriodEnd },
          data: {
            status: SubscriptionStatus.EXPIRED,
            // The date the service ended, however late the job runs.
            endedAt: currentPeriodEnd,
          },
        });

        return count > 0;
      },
    );

    return this.summarize('expire ended subscriptions', scanned, result);
  }

  async renewDueSubscriptions(): Promise<number> {
    const summary = await this.runRenewDueSubscriptionsJob();
    return summary.updated;
  }

  async runRenewDueSubscriptionsJob(): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();
    const now = new Date();

    this.logger.debug(`renew due subscriptions tenantId=${tenantId}`);

    const scanned = await this.prisma.subscription.count({
      where: {
        tenantId,
        status: SubscriptionStatus.ACTIVE,
        cancelAtPeriodEnd: false,
      },
    });

    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        tenantId,
        status: SubscriptionStatus.ACTIVE,
        cancelAtPeriodEnd: false,
        currentPeriodEnd: {
          lt: now,
        },
      },
      orderBy: { currentPeriodEnd: 'asc' },
    });

    const result = await processEach(
      subscriptions,
      'subscription renewal',
      this.logger,
      (subscription) => this.renewUntilCurrent(subscription, now),
    );

    return this.summarize('renew due subscriptions', scanned, result);
  }

  async runGenerateDueInvoicesJob(): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();
    this.logger.debug(`generate due invoices tenantId=${tenantId}`);

    const scanned = await this.prisma.subscription.count({
      where: {
        tenantId,
        status: SubscriptionStatus.ACTIVE,
      },
    });

    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        tenantId,
        status: SubscriptionStatus.ACTIVE,
      },
      orderBy: { currentPeriodEnd: 'asc' },
    });

    const result = await processEach(
      subscriptions,
      'invoice generation',
      this.logger,
      (subscription) =>
        this.prisma.$transaction((tx) =>
          this.ensureIssuedInvoiceForCurrentPeriod(tx, subscription),
        ),
    );

    return this.summarize('generate due invoices', scanned, result);
  }

  /** Synchronizes ACTIVE / PAST_DUE with the unpaid overdue invoices. */
  async updatePastDueSubscriptions(): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();

    this.logger.debug(`update past-due subscriptions tenantId=${tenantId}`);

    const scanned = await this.prisma.subscription.count({
      where: {
        tenantId,
        status: {
          in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAST_DUE],
        },
      },
    });

    const pastDue = await this.prisma.subscription.updateMany({
      where: {
        tenantId,
        status: SubscriptionStatus.ACTIVE,
        invoices: {
          some: {
            status: InvoiceStatus.OVERDUE,
            amountPaid: { lt: this.prisma.invoice.fields.amountDue },
          },
        },
      },
      data: {
        status: SubscriptionStatus.PAST_DUE,
      },
    });
    const recovered = await this.subscriptionRecovery.recoverAllSettled();

    return this.summarize('update past due subscriptions', scanned, {
      updated: pastDue.count + recovered.updated,
      failed: recovered.failed,
    });
  }

  private summarize(
    job: string,
    scanned: number,
    { updated, failed }: BatchResult,
  ): JobSummary {
    const summary = {
      scanned,
      updated,
      skipped: scanned - updated - failed,
      failed,
    };

    this.logger.log(
      `${job} tenantId=${this.tenantContext.getTenantId()} ${JSON.stringify(summary)}`,
    );

    return summary;
  }

  /**
   * Bills the periods missed since the last renewal, one at a time and at most
   * MAX_PERIODS_PER_RUN. The next run continues from there.
   */
  private async renewUntilCurrent(
    subscription: Subscription,
    now: Date,
  ): Promise<boolean> {
    let current = subscription;

    for (
      let periods = 0;
      periods < MAX_PERIODS_PER_RUN && current.currentPeriodEnd < now;
      periods += 1
    ) {
      const renewed = await this.renewOnePeriod(current);

      if (!renewed) {
        break;
      }

      current = renewed;
    }

    return current !== subscription;
  }

  private async renewOnePeriod(
    subscription: Subscription,
  ): Promise<Subscription | null> {
    const periodStart = subscription.currentPeriodEnd;
    const periodEnd = this.computeCurrentPeriodEnd(
      periodStart,
      subscription.intervalSnapshot,
      subscription.intervalCountSnapshot,
      subscription.trialEnd ?? subscription.startDate,
    );

    const renewed = await this.prisma.$transaction(async (tx) => {
      // Matches no row if the subscription was renewed, canceled or moved to
      // PAST_DUE since it was read.
      const result = await tx.subscription.updateMany({
        where: {
          id: subscription.id,
          tenantId: subscription.tenantId,
          status: SubscriptionStatus.ACTIVE,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: subscription.currentPeriodEnd,
        },
        data: {
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
        },
      });

      if (result.count === 0) {
        return null;
      }

      const updated = {
        ...subscription,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      };

      await this.ensureIssuedInvoiceForCurrentPeriod(tx, updated);

      return updated;
    });

    if (renewed) {
      this.logger.log(
        `renewed subscription id=${renewed.id} tenantId=${renewed.tenantId} periodStart=${periodStart.toISOString()} periodEnd=${periodEnd.toISOString()}`,
      );
    }

    return renewed;
  }

  private async ensureIssuedInvoiceForCurrentPeriod(
    tx: Prisma.TransactionClient,
    subscription: Subscription,
  ): Promise<boolean> {
    if (isTrialPeriod(subscription)) {
      return false;
    }

    const { tenantId, currentPeriodStart, currentPeriodEnd } = subscription;
    // Also locks the tenant, so the overlap check below cannot race with another
    // invoice creation.
    const invoiceNumber = await nextInvoiceNumber(tx, tenantId);

    const overlappingInvoice = await tx.invoice.findFirst({
      where: {
        tenantId,
        subscriptionId: subscription.id,
        periodStart: { lt: currentPeriodEnd },
        periodEnd: { gt: currentPeriodStart },
      },
      select: { periodStart: true, periodEnd: true },
    });

    if (overlappingInvoice) {
      const samePeriod =
        overlappingInvoice.periodStart.getTime() ===
          currentPeriodStart.getTime() &&
        overlappingInvoice.periodEnd.getTime() === currentPeriodEnd.getTime();

      if (!samePeriod) {
        this.logger.warn(
          `skipping invoice generation tenantId=${tenantId} subscriptionId=${subscription.id} because an overlapping invoice already exists`,
        );
      }

      return false;
    }

    const settings = await tx.tenantSettings.findUnique({
      where: { tenantId },
      select: { paymentTerms: true },
    });
    const issuedAt = new Date();

    await tx.invoice.create({
      data: {
        tenantId,
        customerId: subscription.customerId,
        subscriptionId: subscription.id,
        invoiceNumber,
        status: InvoiceStatus.ISSUED,
        currency: subscription.currencySnapshot,
        amountDue: subscription.amountSnapshot,
        amountPaid: 0,
        periodStart: currentPeriodStart,
        periodEnd: currentPeriodEnd,
        issuedAt,
        dueAt: this.addDays(
          issuedAt,
          settings?.paymentTerms ?? DEFAULT_PAYMENT_TERMS_DAYS,
        ),
      },
    });

    return true;
  }

  private computeCurrentPeriodEnd(
    startDate: Date,
    interval: BillingInterval,
    intervalCount: number,
    billingAnchor: Date = startDate,
  ): Date {
    const anchorDay = this.billingDay(startDate, billingAnchor);

    switch (interval) {
      case BillingInterval.DAY:
        return this.addDays(startDate, intervalCount);
      case BillingInterval.WEEK:
        return this.addDays(startDate, intervalCount * 7);
      case BillingInterval.MONTH:
        return this.addMonthsClamped(startDate, intervalCount, anchorDay);
      case BillingInterval.YEAR:
        return this.addYearsClamped(startDate, intervalCount, anchorDay);
      default:
        throw new BadRequestException('Unsupported billing interval');
    }
  }

  /**
   * A period that starts on the last day of a short month was moved there from
   * the billing day (31 Jan -> 28 Feb), so the next one returns to that day.
   */
  private billingDay(periodStart: Date, billingAnchor: Date): number {
    const isLastDayOfMonth = this.addDays(periodStart, 1).getUTCDate() === 1;

    return isLastDayOfMonth
      ? Math.max(periodStart.getUTCDate(), billingAnchor.getUTCDate())
      : periodStart.getUTCDate();
  }

  private addDays(date: Date, days: number): Date {
    const result = new Date(date);
    result.setUTCDate(result.getUTCDate() + days);
    return result;
  }

  private addMonthsClamped(
    date: Date,
    months: number,
    dayOfMonth: number,
  ): Date {
    const result = new Date(date);

    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + months);

    const lastDayOfTargetMonth = new Date(
      Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
    ).getUTCDate();

    result.setUTCDate(Math.min(dayOfMonth, lastDayOfTargetMonth));
    return result;
  }

  private addYearsClamped(date: Date, years: number, dayOfMonth: number): Date {
    const result = new Date(date);
    const month = result.getUTCMonth();

    result.setUTCDate(1);
    result.setUTCFullYear(result.getUTCFullYear() + years);
    result.setUTCMonth(month);

    const lastDayOfTargetMonth = new Date(
      Date.UTC(result.getUTCFullYear(), month + 1, 0),
    ).getUTCDate();

    result.setUTCDate(Math.min(dayOfMonth, lastDayOfTargetMonth));
    return result;
  }
}
