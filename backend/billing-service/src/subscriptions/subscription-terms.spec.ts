import { priceOf } from './subscription-terms';

const day = (value: string) => new Date(`${value}T00:00:00Z`);
const discount = (
  value: { rate?: number; amount?: number },
  startsAt: string,
  endsAt?: string,
) => ({
  rate: value.rate ?? null,
  amount: value.amount ?? null,
  startsAt: day(startsAt),
  endsAt: endsAt ? day(endsAt) : null,
});

describe('price of a period', () => {
  const subscription = { amountSnapshot: 333, quantity: 3 };

  it('multiplies the price by the quantity', () => {
    expect(
      priceOf({ ...subscription, discounts: [] }, day('2026-01-01')),
    ).toEqual({ unitAmount: 333, quantity: 3, discountAmount: 0, amount: 999 });
  });

  it('takes the discount of the period, by its start', () => {
    const discounts = [
      discount({ rate: 1000 }, '2026-01-01', '2026-03-01'),
      discount({ amount: 50 }, '2026-03-01'),
    ];
    const amountAt = (date: string) =>
      priceOf({ ...subscription, discounts }, day(date)).amount;

    expect(amountAt('2025-12-01')).toBe(999);
    expect(amountAt('2026-01-01')).toBe(899);
    expect(amountAt('2026-02-01')).toBe(899);
    expect(amountAt('2026-03-01')).toBe(949);
    expect(amountAt('2030-01-01')).toBe(949);
  });
});
