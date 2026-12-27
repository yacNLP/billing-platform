import { BillingInterval, Subscription } from '@prisma/client';

/** The price of a period, brought back to a month. Not rounded. */
export function monthlyAmount(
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
