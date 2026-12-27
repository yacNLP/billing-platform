import type { Prisma } from '@prisma/client';
import { priceOf } from '../subscriptions/subscription-terms';
import { monthlyAmount } from './monthly-amount';

/** What tells the price of a subscription at any date. */
export const HISTORY = {
  customerId: true,
  productId: true,
  status: true,
  isReplaced: true,
  startDate: true,
  trialEnd: true,
  endedAt: true,
  amountSnapshot: true,
  quantity: true,
  intervalSnapshot: true,
  intervalCountSnapshot: true,
  discounts: {
    select: { rate: true, amount: true, startsAt: true, endsAt: true },
    orderBy: { id: 'asc' },
  },
  // The ones that were applied, latest first.
  changes: {
    where: { appliedAt: { not: null } },
    select: {
      effectiveAt: true,
      fromQuantity: true,
      fromAmount: true,
      fromInterval: true,
      fromIntervalCount: true,
    },
    orderBy: { id: 'desc' },
  },
  suspensions: { select: { suspendedAt: true, endedAt: true } },
} satisfies Prisma.SubscriptionSelect;

export type SubscriptionHistory = Prisma.SubscriptionGetPayload<{
  select: typeof HISTORY;
}>;

export type StateAt = {
  isSuspended: boolean;
  /** Per month, without VAT, not rounded. Zero when nothing is billed. */
  monthlyAmount: number;
};

const NOTHING: StateAt = { isSuspended: false, monthlyAmount: 0 };

/**
 * False for older data: live next to a newer subscription, which is not billed,
 * or ended without a date. They count at no date.
 */
export function hasKnownDates({
  endedAt,
  isReplaced,
  status,
}: SubscriptionHistory): boolean {
  return (
    endedAt !== null ||
    (!isReplaced && status !== 'CANCELED' && status !== 'EXPIRED')
  );
}

/**
 * What a subscription was worth at a date, from its changes, its discounts, its
 * trial, its suspensions and its end. The same rules as the MRR of today.
 */
export function stateAt(subscription: SubscriptionHistory, at: Date): StateAt {
  const { endedAt, startDate, suspensions, trialEnd } = subscription;

  if (at < (trialEnd ?? startDate) || (endedAt && endedAt <= at)) {
    return NOTHING;
  }

  if (
    suspensions.some(
      (each) =>
        each.suspendedAt <= at && (each.endedAt === null || at < each.endedAt),
    )
  ) {
    return { isSuspended: true, monthlyAmount: 0 };
  }

  const terms = termsAt(subscription, at);

  return {
    isSuspended: false,
    monthlyAmount: monthlyAmount(priceOf(terms, at).amount, terms),
  };
}

/** Undoes the changes made after the date, from the latest to the first. */
function termsAt(
  subscription: SubscriptionHistory,
  at: Date,
): SubscriptionHistory {
  let terms = subscription;

  for (const change of subscription.changes) {
    if (change.effectiveAt && change.effectiveAt > at) {
      terms = {
        ...terms,
        quantity: change.fromQuantity,
        amountSnapshot: change.fromAmount,
        intervalSnapshot: change.fromInterval,
        intervalCountSnapshot: change.fromIntervalCount,
      };
    }
  }

  return terms;
}
