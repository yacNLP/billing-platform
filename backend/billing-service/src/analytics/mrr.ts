import {
  BillingInterval,
  Prisma,
  Subscription,
  SubscriptionStatus,
} from '@prisma/client';
import { LIVE_STATUSES } from '../subscriptions/live-statuses';
import { priceOf } from '../subscriptions/subscription-terms';
import { hasStarted, isTrialPeriod } from '../subscriptions/subscription-trial';

export type Mrr = {
  currency: string;
  activeMrr: number;
  pastDueMrr: number;
  suspendedMrr: number;
};

/**
 * The monthly recurring revenue of a tenant, by currency, with the quantities
 * and the discounts of the current periods. What is not billed
 * does not count: a free trial, a replaced subscription, one that has not
 * started.
 */
export async function getMrr(
  client: Prisma.TransactionClient,
  tenantId: number,
  now = new Date(),
): Promise<Mrr[]> {
  const subscriptions = await client.subscription.findMany({
    where: {
      tenantId,
      status: { in: LIVE_STATUSES },
      isReplaced: false,
    },
    select: {
      status: true,
      startDate: true,
      currentPeriodEnd: true,
      trialEnd: true,
      amountSnapshot: true,
      quantity: true,
      discounts: true,
      currentPeriodStart: true,
      currencySnapshot: true,
      intervalSnapshot: true,
      intervalCountSnapshot: true,
    },
  });
  const totals = new Map<string, Mrr>();

  for (const subscription of subscriptions) {
    if (isTrialPeriod(subscription) || !hasStarted(subscription, now)) {
      continue;
    }

    const currency = subscription.currencySnapshot;
    const total = totals.get(currency) ?? {
      currency,
      activeMrr: 0,
      pastDueMrr: 0,
      suspendedMrr: 0,
    };
    total[MRR_FIELDS[subscription.status]] += monthlyAmount(
      priceOf(subscription, subscription.currentPeriodStart).amount,
      subscription,
    );
    totals.set(currency, total);
  }

  // Rounded once, so that the cents of each subscription do not add up.
  return [...totals.values()]
    .map((total) => ({
      currency: total.currency,
      activeMrr: Math.round(total.activeMrr),
      pastDueMrr: Math.round(total.pastDueMrr),
      suspendedMrr: Math.round(total.suspendedMrr),
    }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

// Only the live statuses are read.
const MRR_FIELDS: Record<
  SubscriptionStatus,
  'activeMrr' | 'pastDueMrr' | 'suspendedMrr'
> = {
  ACTIVE: 'activeMrr',
  PAST_DUE: 'pastDueMrr',
  SUSPENDED: 'suspendedMrr',
  CANCELED: 'suspendedMrr',
  EXPIRED: 'suspendedMrr',
};

function monthlyAmount(
  amount: number,
  {
    intervalSnapshot,
    intervalCountSnapshot,
  }: Pick<Subscription, 'intervalSnapshot' | 'intervalCountSnapshot'>,
): number {
  const count = Math.max(intervalCountSnapshot, 1);

  switch (intervalSnapshot) {
    case BillingInterval.DAY:
      return (amount * (365 / 12)) / count;
    case BillingInterval.WEEK:
      return (amount * (52 / 12)) / count;
    case BillingInterval.MONTH:
      return amount / count;
    case BillingInterval.YEAR:
      return amount / (12 * count);
  }
}
