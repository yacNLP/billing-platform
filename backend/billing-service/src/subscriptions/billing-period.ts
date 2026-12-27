import { BadRequestException } from '@nestjs/common';
import { BillingInterval, InvoiceStatus, Subscription } from '@prisma/client';

export type BillingPeriod = {
  periodStart: Date;
  periodEnd: Date;
};

type Cadence = Pick<Subscription, 'intervalSnapshot' | 'intervalCountSnapshot'>;

type Cycle = Cadence &
  Pick<
    Subscription,
    'startDate' | 'trialEnd' | 'billingAnchor' | 'currentPeriodEnd'
  >;

/** The period that starts at a date, and is the first one of its cycle. */
export function firstPeriod(cadence: Cadence, periodStart: Date) {
  return periodFrom(cadence, periodStart, periodStart);
}

/**
 * The periods that follow the current one and start before a date, oldest
 * first, up to a maximum.
 */
export function periodsStartedBefore(
  subscription: Cycle,
  limit: Date,
  max: number,
): BillingPeriod[] {
  const anchor =
    subscription.billingAnchor ??
    subscription.trialEnd ??
    subscription.startDate;
  const periods: BillingPeriod[] = [];
  let start = subscription.currentPeriodEnd;

  while (periods.length < max && start < limit) {
    const period = periodFrom(subscription, start, anchor);
    periods.push(period);
    start = period.periodEnd;
  }

  return periods;
}

/**
 * The invoice that prevents a period from being billed, if any. A void invoice
 * bills nothing, but its own period is not billed again.
 */
export function findBlockingInvoice<
  T extends BillingPeriod & { status: InvoiceStatus },
>(invoices: T[], period: BillingPeriod): T | undefined {
  return invoices.find(
    (invoice) =>
      isSamePeriod(invoice, period) ||
      (invoice.status !== InvoiceStatus.VOID && overlaps(invoice, period)),
  );
}

export function isSamePeriod(a: BillingPeriod, b: BillingPeriod): boolean {
  return (
    a.periodStart.getTime() === b.periodStart.getTime() &&
    a.periodEnd.getTime() === b.periodEnd.getTime()
  );
}

/**
 * The first moment of a day. A period covers whole days: starting at the hour
 * somebody clicked would print its last day on the next invoice too.
 */
export function startOfDay(date: Date): Date {
  const result = new Date(date);
  result.setUTCHours(0, 0, 0, 0);
  return result;
}

export function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

function overlaps(a: BillingPeriod, b: BillingPeriod): boolean {
  return a.periodStart < b.periodEnd && a.periodEnd > b.periodStart;
}

function periodFrom(
  { intervalSnapshot, intervalCountSnapshot }: Cadence,
  periodStart: Date,
  anchor: Date,
): BillingPeriod {
  const periodEnd = computePeriodEnd(
    periodStart,
    intervalSnapshot,
    intervalCountSnapshot,
    billingDay(periodStart, anchor),
  );

  // Also false for an invalid date, when the interval is too long.
  if (!(periodEnd > periodStart)) {
    throw new BadRequestException('Invalid billing period');
  }

  return { periodStart, periodEnd };
}

function computePeriodEnd(
  start: Date,
  interval: BillingInterval,
  count: number,
  dayOfMonth: number,
): Date {
  switch (interval) {
    case BillingInterval.DAY:
      return addDays(start, count);
    case BillingInterval.WEEK:
      return addDays(start, count * 7);
    case BillingInterval.MONTH:
      return addMonthsClamped(start, count, dayOfMonth);
    case BillingInterval.YEAR:
      return addMonthsClamped(start, count * 12, dayOfMonth);
  }
}

/**
 * A period that starts on the last day of a short month was moved there from
 * the billing day (31 Jan -> 28 Feb), so the next one returns to that day.
 */
function billingDay(periodStart: Date, anchor: Date): number {
  const isLastDayOfMonth = addDays(periodStart, 1).getUTCDate() === 1;

  return isLastDayOfMonth
    ? Math.max(periodStart.getUTCDate(), anchor.getUTCDate())
    : periodStart.getUTCDate();
}

function addMonthsClamped(date: Date, months: number, dayOfMonth: number) {
  const result = new Date(date);
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);

  const lastDayOfMonth = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();

  result.setUTCDate(Math.min(dayOfMonth, lastDayOfMonth));
  return result;
}
