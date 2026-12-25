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
  SubscriptionSuspension,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { assertConfirmed, confirmationOf } from '../common/confirmation';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import {
  BillingPeriod,
  firstPeriod,
  isSamePeriod,
  periodsStartedBefore,
} from './billing-period';
import { ConfirmServiceChangeDto } from './dto/service-change.dto';
import { getPaymentTermsDays } from '../tenant-settings/payment-terms';
import { getOutstandingDebts, OutstandingDebt } from './outstanding-debt';
import { findReplacedSubscriptionIds } from './replaced-subscriptions';
import {
  BILLED_STATUSES,
  MAX_PERIODS_PER_RUN,
  SubscriptionBillingService,
} from './subscription-billing.service';
import { SubscriptionStatusService } from './subscription-status.service';
import { isTrialPeriod } from './subscription-trial';

const INVOICE_SUMMARY = {
  id: true,
  invoiceNumber: true,
  status: true,
  periodStart: true,
  periodEnd: true,
  amountDue: true,
  amountPaid: true,
  currency: true,
} satisfies Prisma.InvoiceSelect;

type InvoiceSummary = Prisma.InvoiceGetPayload<{
  select: typeof INVOICE_SUMMARY;
}>;

type PreviewBase = {
  subscriptionId: number;
  status: SubscriptionStatus;
  effectiveAt: Date;
  amount: number;
  currency: string;
  outstanding: OutstandingDebt[];
};

export type SuspensionPreview = PreviewBase & {
  /** Started before the suspension and not billed yet: issued on confirmation. */
  periodsToBill: BillingPeriod[];
  /** Days until the due date of these invoices. Null when none is issued. */
  paymentTermsDays: number | null;
  /** Started before the suspension: due in full, without proration. */
  invoicesKept: InvoiceSummary[];
  /** Issued for periods that start in the suspension: an admin decides. */
  invoicesToReview: InvoiceSummary[];
  confirmation: string;
};

export type ResumptionPreview = PreviewBase & {
  suspendedAt: Date;
  resultingStatus: SubscriptionStatus;
  /** KEPT when the resumption falls in a period that is already covered. */
  cycle: 'KEPT' | 'NEW';
  currentPeriod: BillingPeriod;
  /** Issued on confirmation, for a new cycle only. */
  periodToBill: BillingPeriod | null;
  /** Days until the due date of this invoice. Null when none is issued. */
  paymentTermsDays: number | null;
  /** Later periods already started, left to the renewal job. 12 at most. */
  laterPeriods: number;
  /** Must be handled before the resumption can be confirmed. */
  pendingRegularizations: InvoiceSummary[];
  confirmation: string;
};

/**
 * Records the suspensions and resumptions of the service. RevenueOps does not
 * control the service: an admin confirms what really happened, and when, after
 * seeing the consequences.
 */
@Injectable()
export class SubscriptionSuspensionService {
  private readonly logger = new Logger(SubscriptionSuspensionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly subscriptionBilling: SubscriptionBillingService,
    private readonly subscriptionStatus: SubscriptionStatusService,
  ) {}

  async previewSuspension(
    id: number,
    effectiveAt: string,
  ): Promise<SuspensionPreview> {
    const subscription = await this.find(this.prisma, id);
    return this.computeSuspension(
      this.prisma,
      subscription,
      new Date(effectiveAt),
    );
  }

  async suspend(
    id: number,
    dto: ConfirmServiceChangeDto,
  ): Promise<Subscription> {
    const tenantId = this.tenantContext.getTenantId();
    const suspendedAt = new Date(dto.effectiveAt);

    return this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const subscription = await this.find(tx, id);
      const last = await this.findLastSuspension(tx, id);

      // The same request sent twice.
      if (
        subscription.status === SubscriptionStatus.SUSPENDED &&
        last?.suspendedAt.getTime() === suspendedAt.getTime()
      ) {
        return subscription;
      }

      const preview = await this.computeSuspension(
        tx,
        subscription,
        suspendedAt,
      );
      assertConfirmed(preview.confirmation, dto.confirmation);
      await this.billUntil(tx, subscription, suspendedAt);

      const suspension = await tx.subscriptionSuspension.create({
        data: {
          tenantId,
          subscriptionId: id,
          suspendedAt,
          suspendNote: dto.note,
          startedByUserId: this.tenantContext.getActorUserId(),
          regularizations: {
            create: preview.invoicesToReview.map((invoice) => ({
              tenantId,
              invoiceId: invoice.id,
            })),
          },
        },
      });
      await this.changeStatus(tx, id, {
        where: { status: subscription.status },
        data: { status: SubscriptionStatus.SUSPENDED },
        action: AuditLogAction.SubscriptionSuspended,
        effectiveAt: suspendedAt,
        metadata: {
          suspensionId: suspension.id,
          note: dto.note ?? null,
          invoicesToReview: preview.invoicesToReview.length,
        },
      });
      this.logger.log(`suspended subscription id=${id} tenantId=${tenantId}`);

      return this.find(tx, id);
    });
  }

  async previewResumption(
    id: number,
    effectiveAt: string,
  ): Promise<ResumptionPreview> {
    const subscription = await this.find(this.prisma, id);
    return this.computeResumption(
      this.prisma,
      subscription,
      new Date(effectiveAt),
    );
  }

  async resume(
    id: number,
    dto: ConfirmServiceChangeDto,
  ): Promise<Subscription> {
    const tenantId = this.tenantContext.getTenantId();
    const resumedAt = new Date(dto.effectiveAt);

    return this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const subscription = await this.find(tx, id);
      const last = await this.findLastSuspension(tx, id);

      // The same request sent twice.
      if (
        BILLED_STATUSES.includes(subscription.status) &&
        last?.endedAt?.getTime() === resumedAt.getTime()
      ) {
        return subscription;
      }

      const preview = await this.computeResumption(tx, subscription, resumedAt);
      assertConfirmed(preview.confirmation, dto.confirmation);

      if (preview.pendingRegularizations.length > 0) {
        throw new ConflictException(
          'Handle the invoices issued during the suspension before confirming the resumption',
        );
      }

      // What the overdue job would do, so that the status stays consistent with
      // the invoices.
      await tx.invoice.updateMany({
        where: {
          tenantId,
          subscriptionId: id,
          status: InvoiceStatus.ISSUED,
          dueAt: { lt: new Date() },
        },
        data: { status: InvoiceStatus.OVERDUE },
      });
      await this.changeStatus(tx, id, {
        where: { status: SubscriptionStatus.SUSPENDED },
        data: {
          status: preview.resultingStatus,
          ...getCycleChange(subscription, preview),
        },
        action: AuditLogAction.SubscriptionResumed,
        effectiveAt: resumedAt,
        metadata: { note: dto.note ?? null, cycle: preview.cycle },
      });
      await tx.subscriptionSuspension.updateMany({
        where: { tenantId, subscriptionId: id, endedAt: null },
        data: {
          endedAt: resumedAt,
          endReason: 'RESUMED',
          endNote: dto.note,
          endedByUserId: this.tenantContext.getActorUserId(),
        },
      });

      const resumed = await this.find(tx, id);

      if (preview.periodToBill) {
        await this.subscriptionBilling.issueInvoiceForCurrentPeriod(
          tx,
          resumed,
        );
      }

      this.logger.log(`resumed subscription id=${id} tenantId=${tenantId}`);

      return resumed;
    });
  }

  /** Suspensions and status changes of a subscription, newest first. */
  async getHistory(id: number) {
    const tenantId = this.tenantContext.getTenantId();
    await this.find(this.prisma, id);

    const [suspensions, entries] = await Promise.all([
      this.prisma.subscriptionSuspension.findMany({
        where: { tenantId, subscriptionId: id },
        orderBy: { id: 'desc' },
        select: {
          id: true,
          suspendedAt: true,
          suspendNote: true,
          endedAt: true,
          endReason: true,
          endNote: true,
          createdAt: true,
          regularizations: {
            orderBy: { id: 'asc' },
            select: {
              id: true,
              resolution: true,
              note: true,
              resolvedAt: true,
              invoice: { select: INVOICE_SUMMARY },
            },
          },
        },
      }),
      this.prisma.auditLog.findMany({
        where: {
          tenantId,
          entityType: AuditLogEntityType.Subscription,
          entityId: id,
        },
        orderBy: { id: 'desc' },
        take: 100,
        select: { id: true, action: true, metadata: true, createdAt: true },
      }),
    ]);

    return {
      suspensions,
      events: entries.map(({ metadata, ...entry }) => {
        const details = (metadata ?? {}) as Record<string, unknown>;

        return {
          ...entry,
          statusBefore: details.statusBefore ?? null,
          statusAfter: details.statusAfter ?? null,
          effectiveAt: details.effectiveAt ?? entry.createdAt,
          note: details.note ?? null,
        };
      }),
    };
  }

  private async computeSuspension(
    client: Prisma.TransactionClient,
    subscription: Subscription,
    suspendedAt: Date,
  ): Promise<SuspensionPreview> {
    const { id, tenantId, status, startDate } = subscription;

    if (!BILLED_STATUSES.includes(status)) {
      throw new ConflictException(
        `A subscription with status ${status} cannot be suspended`,
      );
    }

    assertNotInFuture(suspendedAt);

    if (suspendedAt < startDate) {
      throw new BadRequestException(
        'The suspension cannot start before the subscription',
      );
    }

    await this.assertNotReplaced(client, id);
    assertNotEnded(subscription, suspendedAt);
    const last = await this.findLastSuspension(client, id);

    if (last?.endedAt && suspendedAt < last.endedAt) {
      throw new BadRequestException(
        'The suspension cannot start before the end of the previous one',
      );
    }

    const invoices = await client.invoice.findMany({
      where: {
        tenantId,
        subscriptionId: id,
        status: { not: InvoiceStatus.VOID },
        periodEnd: { gt: suspendedAt },
      },
      select: INVOICE_SUMMARY,
      orderBy: [{ periodStart: 'asc' }, { id: 'asc' }],
    });
    const periodsToBill = await this.subscriptionBilling.withoutBilled(
      client,
      subscription,
      getPeriodsUntil(subscription, suspendedAt),
    );
    const consequences = {
      ...(await this.getPreviewBase(client, subscription, suspendedAt)),
      periodsToBill,
      paymentTermsDays:
        periodsToBill.length > 0
          ? await getPaymentTermsDays(client, tenantId)
          : null,
      invoicesKept: invoices.filter((i) => i.periodStart < suspendedAt),
      invoicesToReview: invoices.filter((i) => i.periodStart >= suspendedAt),
    };

    return { ...consequences, confirmation: confirmationOf(consequences) };
  }

  private async computeResumption(
    client: Prisma.TransactionClient,
    subscription: Subscription,
    resumedAt: Date,
  ): Promise<ResumptionPreview> {
    const { id, tenantId, status } = subscription;
    const suspension = await this.findLastSuspension(client, id);

    if (
      status !== SubscriptionStatus.SUSPENDED ||
      !suspension ||
      suspension.endedAt
    ) {
      throw new ConflictException(
        `A subscription with status ${status} cannot be resumed`,
      );
    }

    await this.assertNotReplaced(client, id);
    assertNotInFuture(resumedAt);

    if (resumedAt < suspension.suspendedAt) {
      throw new BadRequestException(
        'The resumption cannot be earlier than the suspension',
      );
    }

    assertNotEnded(subscription, resumedAt);
    const pending = await client.invoiceRegularization.findMany({
      where: { tenantId, suspensionId: suspension.id, resolvedAt: null },
      select: { invoice: { select: INVOICE_SUMMARY } },
      orderBy: { id: 'asc' },
    });
    const base = await this.getPreviewBase(client, subscription, resumedAt);
    const { cycle, currentPeriod } = await this.getCycle(
      client,
      subscription,
      resumedAt,
    );
    const consequences = {
      ...base,
      suspendedAt: suspension.suspendedAt,
      resultingStatus: base.outstanding.some((debt) => debt.overdueAmount > 0)
        ? SubscriptionStatus.PAST_DUE
        : SubscriptionStatus.ACTIVE,
      cycle,
      currentPeriod,
      periodToBill: cycle === 'NEW' ? currentPeriod : null,
      paymentTermsDays:
        cycle === 'NEW' ? await getPaymentTermsDays(client, tenantId) : null,
      laterPeriods: subscription.cancelAtPeriodEnd
        ? 0
        : periodsStartedBefore(
            {
              ...subscription,
              ...getCycleChange(subscription, { cycle, currentPeriod }),
            },
            new Date(),
            MAX_PERIODS_PER_RUN,
          ).length,
      pendingRegularizations: pending.map(({ invoice }) => invoice),
    };

    return { ...consequences, confirmation: confirmationOf(consequences) };
  }

  /**
   * A resumption inside a period that is already covered, by an invoice or by
   * the trial, waits for its end: the same days are never billed twice.
   * Otherwise a new cycle starts at the resumption.
   */
  private async getCycle(
    client: Prisma.TransactionClient,
    subscription: Subscription,
    resumedAt: Date,
  ): Promise<{ cycle: 'KEPT' | 'NEW'; currentPeriod: BillingPeriod }> {
    const { currentPeriodStart, currentPeriodEnd } = subscription;
    const existingPeriod = {
      periodStart: currentPeriodStart,
      periodEnd: currentPeriodEnd,
    };

    if (
      resumedAt < currentPeriodEnd &&
      // Set not to renew: a new cycle would extend it beyond its end.
      (isTrialPeriod(subscription) || subscription.cancelAtPeriodEnd)
    ) {
      return { cycle: 'KEPT', currentPeriod: existingPeriod };
    }

    const invoices = await client.invoice.findMany({
      where: {
        tenantId: subscription.tenantId,
        subscriptionId: subscription.id,
        periodEnd: { gt: resumedAt },
      },
      select: { status: true, periodStart: true, periodEnd: true },
      orderBy: { periodStart: 'asc' },
    });
    const billed = invoices.filter((i) => i.status !== InvoiceStatus.VOID);
    let coveredUntil = resumedAt;

    for (const { periodStart, periodEnd } of billed) {
      if (periodStart <= coveredUntil && periodEnd > coveredUntil) {
        coveredUntil = periodEnd;
      }
    }

    if (coveredUntil > resumedAt) {
      return {
        cycle: 'KEPT',
        currentPeriod:
          coveredUntil.getTime() === currentPeriodEnd.getTime()
            ? existingPeriod
            : { periodStart: resumedAt, periodEnd: coveredUntil },
      };
    }

    const newPeriod = firstPeriod(subscription, resumedAt);

    if (billed.some((invoice) => invoice.periodStart < newPeriod.periodEnd)) {
      throw new ConflictException(
        'A later invoice overlaps the cycle that would start at this date. Void it first.',
      );
    }

    if (invoices.some((invoice) => isSamePeriod(invoice, newPeriod))) {
      throw new ConflictException(
        'A void invoice already exists for exactly this period. Confirm the resumption with another time.',
      );
    }

    return { cycle: 'NEW', currentPeriod: newPeriod };
  }

  /** Issues the invoices of the periods that started before the suspension. */
  private async billUntil(
    tx: Prisma.TransactionClient,
    subscription: Subscription,
    suspendedAt: Date,
  ): Promise<void> {
    let current: Subscription | null = subscription;

    if (subscription.currentPeriodStart < suspendedAt) {
      await this.subscriptionBilling.issueInvoiceForCurrentPeriod(tx, current);
    }

    while (
      current &&
      !current.cancelAtPeriodEnd &&
      current.currentPeriodEnd < suspendedAt
    ) {
      current = await this.subscriptionBilling.renewOnePeriod(tx, current);
    }
  }

  private async getPreviewBase(
    client: Prisma.TransactionClient,
    subscription: Subscription,
    effectiveAt: Date,
  ): Promise<PreviewBase> {
    return {
      subscriptionId: subscription.id,
      status: subscription.status,
      effectiveAt,
      amount: subscription.amountSnapshot,
      currency: subscription.currencySnapshot,
      outstanding: await getOutstandingDebts(
        client,
        subscription.tenantId,
        subscription.id,
      ),
    };
  }

  private async changeStatus(
    tx: Prisma.TransactionClient,
    id: number,
    transition: Parameters<SubscriptionStatusService['change']>[2],
  ): Promise<void> {
    const changed = await this.subscriptionStatus.change(tx, [id], transition);

    if (changed === 0) {
      throw new ConflictException(
        'Subscription was updated by another operation. Reload it and try again.',
      );
    }
  }

  private async assertNotReplaced(
    client: Prisma.TransactionClient,
    id: number,
  ): Promise<void> {
    const replacedIds = await findReplacedSubscriptionIds(
      client,
      this.tenantContext.getTenantId(),
    );

    if (replacedIds.includes(id)) {
      throw new ConflictException(
        'This subscription was replaced by a newer one. Cancel it instead.',
      );
    }
  }

  private async find(
    client: Prisma.TransactionClient,
    id: number,
  ): Promise<Subscription> {
    const subscription = await client.subscription.findFirst({
      where: { id, tenantId: this.tenantContext.getTenantId() },
    });

    if (!subscription) {
      throw new NotFoundException(`Subscription with id=${id} not found`);
    }

    return subscription;
  }

  private findLastSuspension(
    client: Prisma.TransactionClient,
    subscriptionId: number,
  ): Promise<SubscriptionSuspension | null> {
    return client.subscriptionSuspension.findFirst({
      where: { subscriptionId, tenantId: this.tenantContext.getTenantId() },
      orderBy: { id: 'desc' },
    });
  }
}

function getPeriodsUntil(
  subscription: Subscription,
  suspendedAt: Date,
): BillingPeriod[] {
  const { currentPeriodStart, currentPeriodEnd } = subscription;
  const current =
    currentPeriodStart < suspendedAt && !isTrialPeriod(subscription)
      ? [{ periodStart: currentPeriodStart, periodEnd: currentPeriodEnd }]
      : [];

  if (subscription.cancelAtPeriodEnd) {
    return current;
  }

  const next = periodsStartedBefore(
    subscription,
    suspendedAt,
    MAX_PERIODS_PER_RUN + 1,
  );

  if (next.length > MAX_PERIODS_PER_RUN) {
    throw new ConflictException(
      'Too many periods are not billed yet. Run the billing catch-up first.',
    );
  }

  return [...current, ...next];
}

function getCycleChange(
  subscription: Subscription,
  { cycle, currentPeriod }: Pick<ResumptionPreview, 'cycle' | 'currentPeriod'>,
) {
  const { periodStart, periodEnd } = currentPeriod;

  if (periodEnd.getTime() === subscription.currentPeriodEnd.getTime()) {
    return {};
  }

  return {
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
    billingAnchor: cycle === 'NEW' ? periodStart : periodEnd,
  };
}

function assertNotInFuture(effectiveAt: Date): void {
  if (effectiveAt > new Date()) {
    throw new BadRequestException(
      'Only a change that already took effect can be confirmed',
    );
  }
}

function assertNotEnded(
  { cancelAtPeriodEnd, currentPeriodEnd }: Subscription,
  effectiveAt: Date,
): void {
  if (cancelAtPeriodEnd && effectiveAt >= currentPeriodEnd) {
    throw new ConflictException(
      'This subscription was set not to renew and ended before this date',
    );
  }
}
