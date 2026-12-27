import type { BillingPeriod } from './billing-period';

const DAY_MS = 24 * 60 * 60 * 1000;

export type Proration = {
  /** The start of the billing day in progress, which counts as a new day. */
  effectiveAt: Date;
  remainingDays: number;
  totalDays: number;
};

/** The days of a period that are left, the one in progress included. */
export function prorate(
  { periodStart, periodEnd }: BillingPeriod,
  at: Date,
): Proration {
  const start = periodStart.getTime();
  const totalDays = Math.max(
    1,
    Math.round((periodEnd.getTime() - start) / DAY_MS),
  );
  const elapsedDays = Math.min(
    totalDays - 1,
    Math.max(0, Math.floor((at.getTime() - start) / DAY_MS)),
  );

  return {
    effectiveAt: new Date(start + elapsedDays * DAY_MS),
    remainingDays: totalDays - elapsedDays,
    totalDays,
  };
}

/**
 * The part of an amount for the days that are left, to the nearest minor unit.
 * The same for an amount and its opposite, so that going back the same day
 * gives back exactly what was billed.
 */
export function proratedPart(
  amount: number,
  { remainingDays, totalDays }: Proration,
): number {
  const numerator = BigInt(Math.abs(amount)) * BigInt(remainingDays);
  const days = BigInt(totalDays);
  const part = Number((2n * numerator + days) / (2n * days));

  return amount < 0 ? -part : part;
}
