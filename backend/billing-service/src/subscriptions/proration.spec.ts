import { prorate, proratedPart } from './proration';

const day = (value: string) => new Date(value);
const APRIL = {
  periodStart: day('2026-04-01T09:30:00Z'),
  periodEnd: day('2026-05-01T09:30:00Z'),
};

describe('proration', () => {
  it('counts the billing day in progress as a day that is left', () => {
    expect(prorate(APRIL, day('2026-04-16T09:30:00Z'))).toEqual({
      effectiveAt: day('2026-04-16T09:30:00Z'),
      remainingDays: 15,
      totalDays: 30,
    });
    // Still the same billing day, although the date changed.
    expect(prorate(APRIL, day('2026-04-17T09:29:59Z'))).toMatchObject({
      effectiveAt: day('2026-04-16T09:30:00Z'),
      remainingDays: 15,
    });
  });

  it('covers the whole period on its first day, and one day on its last', () => {
    expect(prorate(APRIL, APRIL.periodStart).remainingDays).toBe(30);
    expect(prorate(APRIL, day('2026-05-01T09:29:00Z')).remainingDays).toBe(1);
  });

  it('rounds an amount and its opposite the same way', () => {
    const half = { effectiveAt: new Date(), remainingDays: 1, totalDays: 2 };

    expect(proratedPart(5, half)).toBe(3);
    expect(proratedPart(-5, half)).toBe(-3);
    expect(proratedPart(0, half)).toBe(0);
  });

  it('stays exact on the largest amounts', () => {
    const third = { effectiveAt: new Date(), remainingDays: 1, totalDays: 3 };

    expect(proratedPart(2_147_483_647, third)).toBe(715_827_882);
  });
});
