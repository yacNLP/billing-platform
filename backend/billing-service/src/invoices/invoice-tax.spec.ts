import { VatRegime, VatTreatment } from '@prisma/client';
import { creditTotals, totalsOf, vatRateOf } from './invoice-tax';

const line = (amount: number, vatRate: number | null = 2000) => ({
  amount,
  vatRate,
});

describe('invoice tax', () => {
  it('computes the VAT once for each rate, on the sum of its lines', () => {
    // Line by line, each 3.33 would give 0.67 of tax: 2.01 in total.
    const totals = totalsOf([line(333), line(333), line(333), line(1000, 550)]);

    expect(totals).toEqual({
      amountExclTax: 1999,
      amountTax: 255,
      amount: 2254,
      groups: [
        { vatRate: 2000, amount: 999, tax: 200 },
        { vatRate: 550, amount: 1000, tax: 55 },
      ],
    });
  });

  it('rounds half a cent upwards', () => {
    expect(totalsOf([line(50, 550)]).amountTax).toBe(3); // 2.75
    expect(totalsOf([line(100, 550)]).amountTax).toBe(6); // 5.5
    expect(totalsOf([line(100, 540)]).amountTax).toBe(5); // 5.4
  });

  it('says nothing about the VAT when it is not specified', () => {
    expect(totalsOf([line(1000, null)])).toEqual({
      amountExclTax: null,
      amountTax: null,
      amount: 1000,
      groups: [],
    });
  });

  it('refuses a total that the database cannot store', () => {
    expect(() => totalsOf([line(2_000_000_000)])).toThrow('too large');
  });

  it('never credits more or less tax than the invoice has, however it is split', () => {
    let seed = 7;
    const random = (max: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return 1 + (seed % max);
    };

    for (let run = 0; run < 300; run += 1) {
      const lines = Array.from({ length: random(4) }, () =>
        line(random(5000), [2000, 1000, 550, 210][random(4) - 1]),
      );
      const invoice = totalsOf(lines);
      const earlier: ReturnType<typeof line>[] = [];
      let credited = 0;
      let creditedTax = 0;

      for (const { amount, vatRate } of lines) {
        for (let left = amount; left > 0;) {
          const part = line(Math.min(left, random(1500)), vatRate);
          const totals = creditTotals(earlier, [part]);
          expect(totals.amountTax).toBeGreaterThanOrEqual(0);
          credited += totals.amount;
          creditedTax += totals.amountTax ?? 0;
          earlier.push(part);
          left -= part.amount;
        }
      }

      expect(credited).toBe(invoice.amount);
      expect(creditedTax).toBe(invoice.amountTax);
    }
  });

  it('chooses the rate from the regime and the customer', () => {
    const { STANDARD, EXEMPT } = VatRegime;
    const { DOMESTIC, REVERSE_CHARGE, OUTSIDE_EU } = VatTreatment;
    const rate = (
      vatRegime: VatRegime | null,
      vatTreatment: VatTreatment,
      own?: number,
    ) => vatRateOf({ vatRegime, vatTreatment, vatRate: 2000 }, own);

    expect(rate(null, DOMESTIC)).toBeNull();
    expect(rate(STANDARD, DOMESTIC)).toBe(2000);
    expect(rate(STANDARD, DOMESTIC, 550)).toBe(550);
    expect(rate(STANDARD, REVERSE_CHARGE, 550)).toBe(0);
    expect(rate(STANDARD, OUTSIDE_EU)).toBe(0);
    expect(rate(EXEMPT, DOMESTIC, 550)).toBe(0);
  });
});
