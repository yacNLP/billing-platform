import { BadRequestException } from '@nestjs/common';
import { VatRegime, VatTreatment } from '@prisma/client';

const MAX_AMOUNT = 2_147_483_647;

/** What decides the VAT of an invoice. */
export type TaxContext = {
  vatRegime: VatRegime | null;
  /** The usual rate of the company, in basis points. */
  vatRate: number;
  vatTreatment: VatTreatment;
};

type TaxedLine = { amount: number; vatRate: number | null };

export type TaxGroup = { vatRate: number; amount: number; tax: number };

export type InvoiceTotals = {
  /** Null, like the tax, when the VAT is not specified. */
  amountExclTax: number | null;
  amountTax: number | null;
  amount: number;
  groups: TaxGroup[];
};

/** Null when the company did not choose a regime: the VAT is not mentioned. */
export function vatRateOf(
  { vatRegime, vatRate, vatTreatment }: TaxContext,
  ownRate?: number,
): number | null {
  if (vatRegime === null) {
    return null;
  }

  return vatRegime === VatRegime.STANDARD &&
    vatTreatment === VatTreatment.DOMESTIC
    ? (ownRate ?? vatRate)
    : 0;
}

/**
 * The VAT is computed once for each rate, on the sum of its lines, and not line
 * by line: rounding each line would make the total drift.
 */
export function totalsOf(lines: TaxedLine[]): InvoiceTotals {
  const amount = lines.reduce((sum, line) => sum + line.amount, 0);

  if (lines.some(({ vatRate }) => vatRate === null)) {
    assertStorable(amount);
    return { amountExclTax: null, amountTax: null, amount, groups: [] };
  }

  const byRate = new Map<number, number>();

  for (const line of lines) {
    const rate = line.vatRate ?? 0;
    byRate.set(rate, (byRate.get(rate) ?? 0) + line.amount);
  }

  const groups = [...byRate.entries()]
    .sort(([a], [b]) => b - a)
    .map(([vatRate, base]) => ({
      vatRate,
      amount: base,
      tax: taxOn(base, vatRate),
    }));
  const amountTax = groups.reduce((sum, { tax }) => sum + tax, 0);
  assertStorable(amount + amountTax);

  return {
    amountExclTax: amount,
    amountTax,
    amount: amount + amountTax,
    groups,
  };
}

/**
 * The totals of a credit, knowing what the earlier ones already credited. Each
 * is a difference between two totals, so that several partial credits never add
 * up to more, or less, than the tax of the invoice.
 */
export function creditTotals(
  earlier: TaxedLine[],
  credited: TaxedLine[],
): InvoiceTotals {
  const before = totalsOf(earlier);
  const after = totalsOf([...earlier, ...credited]);

  if (after.amountTax === null) {
    return totalsOf(credited);
  }

  const groups = totalsOf(credited).groups.map(({ vatRate, amount }) => ({
    vatRate,
    amount,
    tax: taxOf(after, vatRate) - taxOf(before, vatRate),
  }));
  const amountExclTax = credited.reduce((sum, line) => sum + line.amount, 0);
  const amountTax = groups.reduce((sum, { tax }) => sum + tax, 0);

  return {
    amountExclTax,
    amountTax,
    amount: amountExclTax + amountTax,
    groups,
  };
}

function taxOf({ groups }: InvoiceTotals, rate: number): number {
  return groups.find(({ vatRate }) => vatRate === rate)?.tax ?? 0;
}

/** To the nearest minor unit, half of one upwards. */
function taxOn(amount: number, vatRate: number): number {
  return Math.round((amount * vatRate) / 10_000);
}

function assertStorable(amount: number): void {
  if (amount > MAX_AMOUNT) {
    throw new BadRequestException('The total of the invoice is too large');
  }
}
