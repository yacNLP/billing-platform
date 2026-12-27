import { BadRequestException } from '@nestjs/common';
import type {
  Prisma,
  Subscription,
  SubscriptionChange,
  SubscriptionDiscount,
} from '@prisma/client';
import { type BillingPeriod, periodsStartedBefore } from './billing-period';
import { hasStarted, isTrialPeriod } from './subscription-trial';

const MAX_AMOUNT = 2_147_483_647;

/** What the price of a period depends on, besides the subscription itself. */
export const TERMS = {
  // At most one waits for the next period.
  changes: { where: { appliedAt: null, canceledAt: null } },
  discounts: { orderBy: { id: 'asc' } },
} satisfies Prisma.SubscriptionInclude;

export type WithTerms = Subscription & {
  changes: SubscriptionChange[];
  discounts: SubscriptionDiscount[];
};

type AppliedDiscount = Pick<
  SubscriptionDiscount,
  'rate' | 'amount' | 'startsAt' | 'endsAt'
>;

type DiscountValue = Pick<SubscriptionDiscount, 'rate' | 'amount'>;

export type PeriodPrice = {
  unitAmount: number;
  quantity: number;
  discountAmount: number;
  /** quantity * unitAmount - discountAmount, without VAT. */
  amount: number;
};

/** What one period is billed, without VAT, with the terms of the subscription. */
export function priceOf(
  { amountSnapshot, quantity, discounts }: PricedSubscription,
  periodStart: Date,
): PeriodPrice {
  const discount = discounts.find(
    ({ startsAt, endsAt }) =>
      startsAt <= periodStart && (endsAt === null || periodStart < endsAt),
  );
  const discountAmount = discount
    ? discountOn(amountSnapshot * quantity, discount)
    : 0;

  return {
    unitAmount: amountSnapshot,
    quantity,
    discountAmount,
    amount: amountSnapshot * quantity - discountAmount,
  };
}

type PricedSubscription = Pick<WithTerms, 'amountSnapshot' | 'quantity'> & {
  discounts: AppliedDiscount[];
};

/** The subscription as it will be from its next period. */
export function withWaitingChange(subscription: WithTerms): WithTerms {
  const [change] = subscription.changes;

  return change
    ? {
        ...subscription,
        ...termsOf(change),
        billingAnchor:
          change.interval === subscription.intervalSnapshot
            ? subscription.billingAnchor
            : // A week has no day of the month to come back to.
              subscription.currentPeriodEnd,
        changes: [],
      }
    : subscription;
}

/** The terms that a change gives to its subscription. */
export function termsOf(change: ChangedTerms) {
  return {
    planId: change.planId,
    quantity: change.quantity,
    amountSnapshot: change.amount,
    intervalSnapshot: change.interval,
    intervalCountSnapshot: change.intervalCount,
  };
}

export type ChangedTerms = Pick<
  SubscriptionChange,
  'planId' | 'quantity' | 'amount' | 'interval' | 'intervalCount'
>;

/** The periods after the current one that start before a date, at most max. */
export function nextPeriods(
  subscription: WithTerms,
  limit: Date,
  max: number,
): BillingPeriod[] {
  return periodsStartedBefore(withWaitingChange(subscription), limit, max);
}

/** When the next period that can still be billed differently starts. */
export function nextPeriodStart(subscription: Subscription): Date {
  return hasStarted(subscription) || isTrialPeriod(subscription)
    ? subscription.currentPeriodEnd
    : subscription.currentPeriodStart;
}

/** Refuses a price that an invoice could not have. */
export function assertBillable(price: PeriodPrice): void {
  if (price.amount > MAX_AMOUNT) {
    throw new BadRequestException('The price of a period is too large');
  }

  if (price.amount < 1) {
    throw new BadRequestException(
      'The discount must be lower than the price of a period',
    );
  }
}

function discountOn(amount: number, { rate, amount: fixed }: DiscountValue) {
  return fixed ?? Math.round((amount * (rate ?? 0)) / 10_000);
}
