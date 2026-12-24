import { BillingInterval, InvoiceStatus } from '@prisma/client';
import {
  BillingPeriod,
  findBlockingInvoice,
  firstPeriod,
  periodsStartedBefore,
} from './billing-period';

const date = (day: string) => new Date(`${day}T10:30:00.000Z`);
const ends = (periods: BillingPeriod[]) =>
  periods.map(({ periodEnd }) => periodEnd.toISOString().slice(0, 10));

function subscription(currentPeriodEnd: string, overrides = {}) {
  return {
    intervalSnapshot: BillingInterval.MONTH,
    intervalCountSnapshot: 1,
    startDate: date('2026-01-31'),
    trialEnd: null,
    billingAnchor: null,
    currentPeriodEnd: date(currentPeriodEnd),
    ...overrides,
  };
}

describe('billing periods', () => {
  it('returns to the billing day after a short month', () => {
    const periods = periodsStartedBefore(
      subscription('2026-02-28'),
      date('2026-05-01'),
      12,
    );

    expect(ends(periods)).toEqual(['2026-03-31', '2026-04-30', '2026-05-31']);
  });

  it('follows the day of a new cycle instead of the start date', () => {
    const periods = periodsStartedBefore(
      subscription('2026-02-28', { billingAnchor: date('2026-01-30') }),
      date('2026-03-31'),
      12,
    );

    expect(ends(periods)).toEqual(['2026-03-30', '2026-04-30']);
  });

  it('handles 29 February for yearly plans', () => {
    const yearly = {
      intervalSnapshot: BillingInterval.YEAR,
      intervalCountSnapshot: 1,
    };

    expect(ends([firstPeriod(yearly, date('2028-02-29'))])).toEqual([
      '2029-02-28',
    ]);
  });

  it('excludes a period that starts exactly at the limit', () => {
    const next = subscription('2026-02-28');

    expect(periodsStartedBefore(next, date('2026-02-28'), 12)).toEqual([]);
    expect(periodsStartedBefore(next, date('2026-06-15'), 2)).toHaveLength(2);
  });

  it('rejects an interval that leads to an invalid date', () => {
    expect(() =>
      firstPeriod(
        {
          intervalSnapshot: BillingInterval.MONTH,
          intervalCountSnapshot: 2_147_483_647,
        },
        date('2026-01-01'),
      ),
    ).toThrow('Invalid billing period');
  });

  it('blocks overlaps, and the exact period of a void invoice', () => {
    const period = {
      periodStart: date('2026-03-01'),
      periodEnd: date('2026-04-01'),
    };
    const earlier = {
      periodStart: date('2026-02-15'),
      periodEnd: date('2026-03-15'),
    };
    const { ISSUED, VOID } = InvoiceStatus;

    expect(
      findBlockingInvoice([{ ...earlier, status: ISSUED }], period),
    ).toBeDefined();
    expect(
      findBlockingInvoice([{ ...earlier, status: VOID }], period),
    ).toBeUndefined();
    expect(
      findBlockingInvoice([{ ...period, status: VOID }], period),
    ).toBeDefined();
    // Consecutive periods share a boundary without overlapping.
    expect(
      findBlockingInvoice(
        [
          {
            periodStart: date('2026-02-01'),
            periodEnd: period.periodStart,
            status: ISSUED,
          },
        ],
        period,
      ),
    ).toBeUndefined();
  });
});
