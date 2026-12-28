import { Injectable, Logger } from '@nestjs/common';
import { Prisma, Subscription, SubscriptionStatus } from '@prisma/client';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { assertConfirmed, confirmationOf } from '../common/confirmation';
import { errorMessage } from '../common/error.util';
import { BatchResult, processEach, summarize } from '../common/process-each';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { issueInvoice, subscriptionLineText } from '../invoices/issue-invoice';
import {
  describeMissing,
  findMissingDetails,
  isComplete,
} from '../invoices/invoice-requirements';
import { PrismaService } from '../prisma.service';
import { getPaymentTermsDays } from '../tenant-settings/payment-terms';
import { addDays, BillingPeriod, findBlockingInvoice } from './billing-period';
import type {
  BillingPreview,
  BillingPreviewItem,
} from './billing-preview.type';
import { type GetTotals, getInvoiceTotals } from './invoice-total';
import {
  nextPeriods,
  priceOf,
  TERMS,
  termsOf,
  withWaitingChange,
  type WithTerms,
} from './subscription-terms';
import { changeEntry } from './change-entry';
import { hasStarted, isTrialPeriod } from './subscription-trial';

/**
 * The statuses whose service is maintained, and which are therefore billed. A
 * late payment does not stop billing, only a suspension of the service does.
 */
export const BILLED_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.PAST_DUE,
];

// Keeps a wrong start date, years in the past, from billing hundreds of periods
// at once.
export const MAX_PERIODS_PER_RUN = 12;

const CATCH_UP_TIMEOUT_MS = 20_000;

const PREVIEW_BATCH_SIZE = 1000;

const INVOICED_PERIOD = {
  subscriptionId: true,
  status: true,
  periodStart: true,
  periodEnd: true,
} satisfies Prisma.InvoiceSelect;

type InvoicedPeriod = Prisma.InvoiceGetPayload<{
  select: typeof INVOICED_PERIOD;
}>;

class UnbilledPeriodError extends Error {
  constructor() {
    super('The current period is not billed: generate the due invoices first');
  }
}

/** Opens and invoices the periods of the subscriptions of the tenant. */
@Injectable()
export class SubscriptionBillingService {
  private readonly logger = new Logger(SubscriptionBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  /** What the renewal job would bill, including the catch-ups. */
  async previewRenewals(now = new Date()): Promise<BillingPreview> {
    return this.preview(
      await this.findRenewable(now),
      renewalPeriods(now),
      assertCurrentPeriodBilled,
    );
  }

  /** The part of previewRenewals that needs a confirmation. */
  async previewCatchUps(now = new Date()): Promise<BillingPreviewItem[]> {
    const { items } = await this.preview(
      (await this.findRenewable(now)).filter(
        (subscription) => nextPeriods(subscription, now, 2).length > 1,
      ),
      renewalPeriods(now),
      assertCurrentPeriodBilled,
    );

    return items.filter(({ isCatchUp }) => isCatchUp);
  }

  /** What the invoice generation job would bill. */
  async previewDueInvoices(): Promise<BillingPreview> {
    const preview = await this.preview(
      await this.findBilled(),
      currentBillablePeriods,
    );
    const items = preview.items.filter(
      ({ invoices, error }) => invoices.length > 0 || error,
    );

    return { ...preview, items };
  }

  /**
   * Renews the subscriptions whose period is over. One that missed several
   * periods is a catch-up: it is left alone unless the run comes with the
   * confirmation of a preview, and then bills exactly what was confirmed.
   */
  async runRenewDueSubscriptionsJob(
    confirmation?: string,
  ): Promise<JobSummary> {
    const now = new Date();
    const scanned = await this.prisma.subscription.count({
      where: this.renewableWhere(),
    });

    const result =
      confirmation === undefined
        ? await this.renewWithoutCatchUps(now)
        : await this.renewAsConfirmed(confirmation, now);

    return summarize('renew due subscriptions', scanned, result, this.logger);
  }

  private async renewWithoutCatchUps(now: Date): Promise<BatchResult> {
    return processEach(
      await this.findRenewable(now),
      'subscription renewal',
      this.logger,
      async (subscription) => {
        if (nextPeriods(subscription, now, 2).length > 1) {
          return false;
        }

        assertCurrentPeriodBilled(
          subscription,
          await this.findInvoices(this.prisma, [subscription]),
        );

        const renewed = await this.prisma.$transaction((tx) =>
          this.renewOnePeriod(tx, subscription),
        );

        return renewed !== null;
      },
    );
  }

  private async renewAsConfirmed(
    confirmation: string,
    now: Date,
  ): Promise<BatchResult> {
    const { items, ...preview } = await this.previewRenewals(now);
    assertConfirmed(preview.confirmation, confirmation);

    return processEach(
      items.map((item) => ({ ...item, id: item.subscriptionId })),
      'subscription renewal',
      this.logger,
      ({ id, ...item }) =>
        this.renewConfirmedItem(id, item, preview.paymentTermsDays, now),
    );
  }

  /**
   * Bills all the confirmed periods of a subscription, or none. Its data can
   * change while the previous ones are billed, so the consequences are computed
   * again under the lock: the subscription is skipped if they are different.
   */
  private renewConfirmedItem(
    id: number,
    confirmed: BillingPreviewItem,
    paymentTermsDays: number,
    now: Date,
  ): Promise<boolean> {
    const tenantId = this.tenantContext.getTenantId();

    if (confirmed.isIncomplete) {
      return Promise.resolve(false);
    }

    if (confirmed.error) {
      throw new Error(confirmed.error);
    }

    return this.prisma.$transaction(
      async (tx) => {
        await lockTenant(tx, tenantId);
        let current: WithTerms | null = await tx.subscription.findFirst({
          where: {
            ...this.renewableWhere(),
            id,
            currentPeriodEnd: { lt: now },
          },
          include: TERMS,
        });
        const isUnchanged =
          current !== null &&
          confirmationOf(
            this.previewItem(
              current,
              await getInvoiceTotals(tx, tenantId, [current]),
              renewalPeriods(now),
              await this.findInvoices(tx, [current]),
              await findMissingDetails(tx, tenantId, [current.customerId]),
              assertCurrentPeriodBilled,
            ),
          ) === confirmationOf(confirmed) &&
          (await getPaymentTermsDays(tx, tenantId)) === paymentTermsDays;

        if (!isUnchanged) {
          this.logger.warn(
            `skipped renewal id=${id}: it changed since its confirmation`,
          );
          return false;
        }

        const periods =
          confirmed.invoices.length + confirmed.alreadyBilledPeriods;

        for (let i = 0; i < periods; i += 1) {
          current = current && (await this.renewOnePeriod(tx, current));

          if (!current) {
            throw new Error('A confirmed period could not be billed');
          }
        }

        return true;
      },
      { timeout: CATCH_UP_TIMEOUT_MS },
    );
  }

  async runGenerateDueInvoicesJob(): Promise<JobSummary> {
    const subscriptions = await this.findBilled();
    // Most of them are already billed: only the others need the lock.
    const { items } = await this.preview(subscriptions, currentBillablePeriods);
    const toBill = new Set(
      items
        .filter(({ invoices, error }) => invoices.length > 0 || error)
        .map(({ subscriptionId }) => subscriptionId),
    );
    const result = await processEach(
      subscriptions.filter(({ id }) => toBill.has(id)),
      'invoice generation',
      this.logger,
      ({ id }) =>
        this.prisma.$transaction(async (tx) => {
          await lockTenant(tx, this.tenantContext.getTenantId());
          // Read again under the lock: it may have been suspended or canceled.
          const subscription = await tx.subscription.findFirst({
            where: { id, ...this.billedWhere() },
          });

          return subscription
            ? this.issueInvoiceForCurrentPeriod(tx, subscription)
            : false;
        }),
    );

    return summarize(
      'generate due invoices',
      subscriptions.length,
      result,
      this.logger,
    );
  }

  /**
   * Opens the next period of a subscription and issues its invoice. Returns null
   * if another operation renewed, suspended or ended it since it was read.
   */
  async renewOnePeriod(
    tx: Prisma.TransactionClient,
    { id, tenantId, currentPeriodEnd }: Subscription,
  ): Promise<WithTerms | null> {
    // Before the subscription, in the same order as every other operation, so
    // that two of them cannot wait for each other.
    await lockTenant(tx, tenantId);
    const subscription = await tx.subscription.findFirst({
      where: {
        id,
        tenantId,
        status: { in: BILLED_STATUSES },
        cancelAtPeriodEnd: false,
        currentPeriodEnd,
      },
      include: TERMS,
    });
    const [period] = subscription
      ? nextPeriods(subscription, new Date(), 1)
      : [];

    if (!subscription || !period) {
      return null;
    }

    const renewed = await this.applyWaitingChange(
      tx,
      subscription,
      period.periodStart,
      {
        currentPeriodStart: period.periodStart,
        currentPeriodEnd: period.periodEnd,
      },
    );
    await this.issueInvoiceForCurrentPeriod(tx, renewed);

    return renewed;
  }

  /**
   * Moves a locked subscription to a new period, with the change of plan or
   * quantity that was waiting for it.
   */
  async applyWaitingChange(
    tx: Prisma.TransactionClient,
    subscription: WithTerms,
    effectiveAt: Date,
    data: Prisma.SubscriptionUncheckedUpdateInput,
  ): Promise<WithTerms> {
    const [change] = subscription.changes;

    if (change) {
      await tx.subscriptionChange.update({
        where: { id: change.id },
        data: { appliedAt: new Date(), effectiveAt },
      });
    }

    const updated = await tx.subscription.update({
      where: { id: subscription.id, tenantId: subscription.tenantId },
      data: {
        ...(change
          ? {
              ...termsOf(change),
              billingAnchor: withWaitingChange(subscription).billingAnchor,
            }
          : {}),
        ...data,
      },
      include: TERMS,
    });

    if (change) {
      await this.auditLogs.recordIn(tx, [
        changeEntry(AuditLogAction.SubscriptionChanged, change, {
          effectiveAt: effectiveAt.toISOString(),
        }),
      ]);
    }

    return updated;
  }

  /** Issues the invoice of the current period, unless it is already billed. */
  async issueInvoiceForCurrentPeriod(
    tx: Prisma.TransactionClient,
    subscription: Subscription,
  ): Promise<boolean> {
    const { tenantId } = subscription;
    const [period] = currentBillablePeriods(subscription);

    if (!period) {
      return false;
    }

    // Also locks the tenant, so the check below cannot race with another
    // invoice creation.
    await lockTenant(tx, tenantId);
    const [unbilled] = await this.withoutBilled(tx, subscription, [period]);

    if (!unbilled) {
      return false;
    }

    const issuedAt = new Date();
    const { plan, customer, ...terms } =
      await tx.subscription.findUniqueOrThrow({
        where: { id: subscription.id },
        select: {
          plan: { select: { name: true } },
          customer: { select: { locale: true } },
          amountSnapshot: true,
          quantity: true,
          discounts: true,
        },
      });
    const price = priceOf(terms, period.periodStart);

    await issueInvoice(tx, {
      tenantId,
      customerId: subscription.customerId,
      subscriptionId: subscription.id,
      currency: subscription.currencySnapshot,
      ...period,
      issuedAt,
      dueAt: addDays(issuedAt, await getPaymentTermsDays(tx, tenantId)),
      lines: [
        {
          description: subscriptionLineText(plan.name, period, customer.locale),
          quantity: price.quantity,
          unitAmount: price.unitAmount,
          discountAmount: price.discountAmount,
        },
      ],
    });

    return true;
  }

  /** Keeps the periods that no invoice covers yet. */
  async withoutBilled(
    client: Prisma.TransactionClient,
    subscription: Pick<Subscription, 'id' | 'tenantId'>,
    periods: BillingPeriod[],
  ): Promise<BillingPeriod[]> {
    if (periods.length === 0) {
      return [];
    }

    const invoices = await client.invoice.findMany({
      where: {
        tenantId: subscription.tenantId,
        subscriptionId: subscription.id,
        subscriptionChangeId: null,
        periodStart: { lt: periods[periods.length - 1].periodEnd },
        periodEnd: { gt: periods[0].periodStart },
      },
      select: INVOICED_PERIOD,
    });

    return unbilledPeriods(invoices, periods);
  }

  /**
   * The invoices of the current and later periods of several subscriptions, to
   * preview thousands of them without a query for each.
   */
  private async findInvoices(
    client: Prisma.TransactionClient,
    subscriptions: Subscription[],
  ): Promise<InvoicedPeriod[]> {
    const invoices: InvoicedPeriod[] = [];

    for (let i = 0; i < subscriptions.length; i += PREVIEW_BATCH_SIZE) {
      const batch = subscriptions.slice(i, i + PREVIEW_BATCH_SIZE);
      const oldestStart = Math.min(
        ...batch.map((item) => item.currentPeriodStart.getTime()),
      );

      invoices.push(
        ...(await client.invoice.findMany({
          where: {
            tenantId: this.tenantContext.getTenantId(),
            subscriptionId: { in: batch.map(({ id }) => id) },
            subscriptionChangeId: null,
            periodEnd: { gt: new Date(oldestStart) },
          },
          select: INVOICED_PERIOD,
        })),
      );
    }

    return invoices;
  }

  private async preview(
    subscriptions: WithTerms[],
    getPeriods: (subscription: WithTerms) => BillingPeriod[],
    check?: typeof assertCurrentPeriodBilled,
  ): Promise<BillingPreview> {
    const invoices = new Map<number, InvoicedPeriod[]>();

    for (const invoice of await this.findInvoices(this.prisma, subscriptions)) {
      const { subscriptionId } = invoice;

      if (subscriptionId !== null) {
        const others = invoices.get(subscriptionId) ?? [];
        invoices.set(subscriptionId, [...others, invoice]);
      }
    }

    const getTotals = await getInvoiceTotals(
      this.prisma,
      this.tenantContext.getTenantId(),
      subscriptions,
    );
    const getMissing = await findMissingDetails(
      this.prisma,
      this.tenantContext.getTenantId(),
      subscriptions.map(({ customerId }) => customerId),
    );
    const items = subscriptions.map((subscription) =>
      this.previewItem(
        subscription,
        getTotals,
        getPeriods,
        invoices.get(subscription.id) ?? [],
        getMissing,
        check,
      ),
    );

    const paymentTermsDays = await getPaymentTermsDays(
      this.prisma,
      this.tenantContext.getTenantId(),
    );

    const totals = new Map<string, BillingPreview['totals'][number]>();

    for (const { amount, currency } of items.flatMap((i) => i.invoices)) {
      const total = totals.get(currency) ?? {
        currency,
        amount: 0,
        invoices: 0,
      };
      total.amount += amount;
      total.invoices += 1;
      totals.set(currency, total);
    }

    return {
      items,
      paymentTermsDays,
      totals: [...totals.values()],
      confirmation: confirmationOf({ items, paymentTermsDays }),
    };
  }

  private previewItem(
    subscription: WithTerms,
    getTotals: GetTotals,
    getPeriods: (subscription: WithTerms) => BillingPeriod[],
    invoices: InvoicedPeriod[],
    getMissing: Awaited<ReturnType<typeof findMissingDetails>>,
    check?: typeof assertCurrentPeriodBilled,
  ): BillingPreviewItem {
    const item: BillingPreviewItem = {
      subscriptionId: subscription.id,
      customerId: subscription.customerId,
      status: subscription.status,
      isCatchUp: false,
      hasMore: false,
      invoices: [],
      alreadyBilledPeriods: 0,
      error: null,
      isIncomplete: false,
    };

    try {
      check?.(subscription, invoices);
      const allPeriods = getPeriods(subscription);
      const periods = allPeriods.slice(0, MAX_PERIODS_PER_RUN);
      const toBill = unbilledPeriods(invoices, periods);
      const { missing, name } = getMissing(subscription.customerId);

      if (toBill.length > 0 && !isComplete(missing)) {
        return {
          ...item,
          error: describeMissing(missing, name)[0],
          isIncomplete: true,
        };
      }

      const amountOf = ({ periodStart }: BillingPeriod) => {
        const terms =
          periodStart < subscription.currentPeriodEnd
            ? subscription
            : withWaitingChange(subscription);
        const price = priceOf(terms, periodStart);

        return getTotals(subscription, price.amount).amount;
      };

      return {
        ...item,
        isCatchUp: periods.length > 1,
        hasMore: allPeriods.length > periods.length,
        invoices: toBill.map((period) => ({
          ...period,
          amount: amountOf(period),
          currency: subscription.currencySnapshot,
        })),
        alreadyBilledPeriods: periods.length - toBill.length,
      };
    } catch (e: unknown) {
      this.logger.error(
        `billing preview failed id=${subscription.id}: ${errorMessage(e)}`,
      );
      return {
        ...item,
        error:
          e instanceof UnbilledPeriodError
            ? e.message
            : 'The billing periods cannot be computed',
      };
    }
  }

  private async findBilled(): Promise<WithTerms[]> {
    return this.prisma.subscription.findMany({
      include: TERMS,
      where: this.billedWhere(),
      orderBy: [{ currentPeriodEnd: 'asc' }, { id: 'asc' }],
    });
  }

  private async findRenewable(now: Date): Promise<WithTerms[]> {
    return this.prisma.subscription.findMany({
      include: TERMS,
      where: {
        ...this.renewableWhere(),
        currentPeriodEnd: { lt: now },
      },
      orderBy: [{ currentPeriodEnd: 'asc' }, { id: 'asc' }],
    });
  }

  private renewableWhere() {
    return {
      ...this.billedWhere(),
      cancelAtPeriodEnd: false,
    };
  }

  private billedWhere() {
    return {
      tenantId: this.tenantContext.getTenantId(),
      status: { in: BILLED_STATUSES },
      isReplaced: false,
    };
  }
}

function unbilledPeriods(
  invoices: InvoicedPeriod[],
  periods: BillingPeriod[],
): BillingPeriod[] {
  return periods.filter((period) => !findBlockingInvoice(invoices, period));
}

/**
 * A renewal only bills the next period. A current one that nobody billed, as
 * when a subscription started while no job was running, would be lost.
 */
function assertCurrentPeriodBilled(
  subscription: Subscription,
  invoices: InvoicedPeriod[],
): void {
  if (
    unbilledPeriods(invoices, currentBillablePeriods(subscription)).length > 0
  ) {
    throw new UnbilledPeriodError();
  }
}

/** One more than a run bills, to tell that others remain. */
function renewalPeriods(now: Date) {
  return (subscription: WithTerms) =>
    nextPeriods(subscription, now, MAX_PERIODS_PER_RUN + 1);
}

function currentBillablePeriods(subscription: Subscription): BillingPeriod[] {
  return isTrialPeriod(subscription) || !hasStarted(subscription)
    ? []
    : [
        {
          periodStart: subscription.currentPeriodStart,
          periodEnd: subscription.currentPeriodEnd,
        },
      ];
}
