import { BadRequestException } from '@nestjs/common';

/** A calendar month, in UTC like every date of the billing: "2027-01". */
export type Month = string;

export const MAX_MONTHS = 36;
const DEFAULT_MONTHS = 12;

export function monthOf(date: Date): Month {
  return date.toISOString().slice(0, 7);
}

export function startOfMonth(month: Month): Date {
  return new Date(`${month}-01T00:00:00.000Z`);
}

export function addMonths(month: Month, count: number): Month {
  const start = startOfMonth(month);
  return monthOf(
    new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + count, 1)),
  );
}

/** Both included. The last twelve months unless told otherwise. */
export function monthsBetween(
  { from, to }: { from?: Month; to?: Month },
  now: Date,
): Month[] {
  const last = to ?? monthOf(now);
  let month = from ?? addMonths(last, 1 - DEFAULT_MONTHS);
  const months: Month[] = [];

  while (month <= last && months.length <= MAX_MONTHS) {
    months.push(month);
    month = addMonths(month, 1);
  }

  return months;
}

export function assertPeriod(months: Month[], now: Date): void {
  if (months.length === 0) {
    throw new BadRequestException('The period ends before it starts');
  }

  if (months.length > MAX_MONTHS) {
    throw new BadRequestException(
      `A report covers ${MAX_MONTHS} months at most`,
    );
  }

  if (months[months.length - 1] > monthOf(now)) {
    throw new BadRequestException('The period cannot end in the future');
  }
}
