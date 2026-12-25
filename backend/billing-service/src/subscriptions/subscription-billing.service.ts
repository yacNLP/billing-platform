import { Injectable, Logger } from '@nestjs/common';
import {
  InvoiceStatus,
  Prisma,
  Subscription,
  SubscriptionStatus,
} from '@prisma/client';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { assertConfirmed, confirmationOf } from '../common/confirmation';
import { errorMessage } from '../common/error.util';
import { BatchResult, processEach, summarize } from '../common/process-each';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { nextInvoiceNumber } from '../invoices/invoice-number';
import { PrismaService } from '../prisma.service';
import { getPaymentTermsDays } from '../tenant-settings/payment-terms';
import {
  addDays,
  BillingPeriod,
  findBlockingInvoice,
  periodsStartedBefore,
} from './billing-period';
import type {
  BillingPreview,
  BillingPreviewItem,
} from './billing-preview.type';
import { findReplacedSubscriptionIds } from './replaced-subscriptions';
import { isTrialPeriod } from './subscription-trial';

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

/** Opens and invoices the periods of the subscriptions of the tenant. */
@Injectable()
export class SubscriptionBillingService {
  private readonly logger = new Logger(SubscriptionBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {}

  /** What the renewal job would bill, including the catch-ups. */
  async previewRenewals(now = new Date()): Promise<BillingPreview> {
    return this.preview(await this.findRenewable(now), renewalPeriods(now));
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
      where: await this.renewableWhere(this.prisma),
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
        if (periodsStartedBefore(subscription, now, 2).length > 1) {
          return false;
        }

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

    if (confirmed.error) {
      throw new Error(confirmed.error);
    }

    return this.prisma.$transaction(
      async (tx) => {
        await lockTenant(tx, tenantId);
        let current: Subscription | null = await tx.subscription.findFirst({
          where: {
            ...(await this.renewableWhere(tx)),
            id,
            currentPeriodEnd: { lt: now },
          },
        });
        const isUnchanged =
          current !== null &&
          confirmationOf(
            await this.previewItem(tx, current, renewalPeriods(now)),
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
    const result = await processEach(
      subscriptions,
      'invoice generation',
      this.logger,
      ({ id }) =>
        this.prisma.$transaction(async (tx) => {
          await lockTenant(tx, this.tenantContext.getTenantId());
          // Read again under the lock: it may have been suspended or canceled.
          const subscription = await tx.subscription.findFirst({
            where: { id, ...(await this.billedWhere(tx)) },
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
    subscription: Subscription,
  ): Promise<Subscription | null> {
    const [period] = periodsStartedBefore(subscription, new Date(), 1);

    if (!period) {
      return null;
    }

    // Before the subscription, in the same order as every other operation, so
    // that two of them cannot wait for each other.
    await lockTenant(tx, subscription.tenantId);

    const data = {
      currentPeriodStart: period.periodStart,
      currentPeriodEnd: period.periodEnd,
    };
    const { count } = await tx.subscription.updateMany({
      where: {
        id: subscription.id,
        tenantId: subscription.tenantId,
        status: { in: BILLED_STATUSES },
        cancelAtPeriodEnd: false,
        currentPeriodEnd: subscription.currentPeriodEnd,
      },
      data,
    });

    if (count === 0) {
      return null;
    }

    const renewed = { ...subscription, ...data };
    await this.issueInvoiceForCurrentPeriod(tx, renewed);

    return renewed;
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
    const invoiceNumber = await nextInvoiceNumber(tx, tenantId);
    const [unbilled] = await this.withoutBilled(tx, subscription, [period]);

    if (!unbilled) {
      return false;
    }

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
        ...period,
        issuedAt,
        dueAt: addDays(issuedAt, await getPaymentTermsDays(tx, tenantId)),
      },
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
        periodStart: { lt: periods[periods.length - 1].periodEnd },
        periodEnd: { gt: periods[0].periodStart },
      },
      select: { status: true, periodStart: true, periodEnd: true },
    });

    return periods.filter((period) => !findBlockingInvoice(invoices, period));
  }

  private async preview(
    subscriptions: Subscription[],
    getPeriods: (subscription: Subscription) => BillingPeriod[],
  ): Promise<BillingPreview> {
    const items: BillingPreviewItem[] = [];

    for (const subscription of subscriptions) {
      items.push(await this.previewItem(this.prisma, subscription, getPeriods));
    }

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

  private async previewItem(
    client: Prisma.TransactionClient,
    subscription: Subscription,
    getPeriods: (subscription: Subscription) => BillingPeriod[],
  ): Promise<BillingPreviewItem> {
    const item: BillingPreviewItem = {
      subscriptionId: subscription.id,
      customerId: subscription.customerId,
      status: subscription.status,
      isCatchUp: false,
      hasMore: false,
      invoices: [],
      alreadyBilledPeriods: 0,
      error: null,
    };

    try {
      const allPeriods = getPeriods(subscription);
      const periods = allPeriods.slice(0, MAX_PERIODS_PER_RUN);
      const toBill = await this.withoutBilled(client, subscription, periods);

      return {
        ...item,
        isCatchUp: periods.length > 1,
        hasMore: allPeriods.length > periods.length,
        invoices: toBill.map((period) => ({
          ...period,
          amount: subscription.amountSnapshot,
          currency: subscription.currencySnapshot,
        })),
        alreadyBilledPeriods: periods.length - toBill.length,
      };
    } catch (e: unknown) {
      this.logger.error(
        `billing preview failed id=${subscription.id}: ${errorMessage(e)}`,
      );
      return { ...item, error: 'The billing periods cannot be computed' };
    }
  }

  private async findBilled(): Promise<Subscription[]> {
    return this.prisma.subscription.findMany({
      where: await this.billedWhere(this.prisma),
      orderBy: [{ currentPeriodEnd: 'asc' }, { id: 'asc' }],
    });
  }

  private async findRenewable(now: Date): Promise<Subscription[]> {
    return this.prisma.subscription.findMany({
      where: {
        ...(await this.renewableWhere(this.prisma)),
        currentPeriodEnd: { lt: now },
      },
      orderBy: [{ currentPeriodEnd: 'asc' }, { id: 'asc' }],
    });
  }

  private async renewableWhere(client: Prisma.TransactionClient) {
    return {
      ...(await this.billedWhere(client)),
      cancelAtPeriodEnd: false,
    };
  }

  private async billedWhere(client: Prisma.TransactionClient) {
    const tenantId = this.tenantContext.getTenantId();

    return {
      tenantId,
      status: { in: BILLED_STATUSES },
      NOT: { id: { in: await findReplacedSubscriptionIds(client, tenantId) } },
    };
  }
}

/** One more than a run bills, to tell that others remain. */
function renewalPeriods(now: Date) {
  return (subscription: Subscription) =>
    periodsStartedBefore(subscription, now, MAX_PERIODS_PER_RUN + 1);
}

function currentBillablePeriods(subscription: Subscription): BillingPeriod[] {
  return isTrialPeriod(subscription)
    ? []
    : [
        {
          periodStart: subscription.currentPeriodStart,
          periodEnd: subscription.currentPeriodEnd,
        },
      ];
}
