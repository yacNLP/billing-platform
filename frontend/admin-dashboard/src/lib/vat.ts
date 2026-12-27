type TaxedLine = { amount: number; vatRate: number | null };

/** Computed like the API: once for each rate, on the sum of its lines. */
export function getTotals(lines: TaxedLine[]) {
  const byRate = new Map<number, number>();

  for (const { amount, vatRate } of lines) {
    if (vatRate !== null) {
      byRate.set(vatRate, (byRate.get(vatRate) ?? 0) + amount);
    }
  }

  const groups = [...byRate]
    .sort(([a], [b]) => b - a)
    .map(([vatRate, amount]) => ({
      vatRate,
      amount,
      tax: Math.round((amount * vatRate) / 10_000),
    }));
  const amountExclTax = lines.reduce((sum, { amount }) => sum + amount, 0);
  const amountTax = groups.reduce((sum, { tax }) => sum + tax, 0);

  return { amountExclTax, amountTax, amount: amountExclTax + amountTax, groups };
}

/** 2000 is "20%". */
export function formatVatRate(basisPoints: number): string {
  return `${basisPoints / 100}%`;
}

/** "5,5" is 550. Null when it is not a rate. */
export function toVatRate(input: string): number | null {
  const match = /^(\d{1,2})(?:[.,](\d{1,2}))?$/.exec(input.trim());
  const rate = match
    ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"))
    : 0;

  return rate > 0 && rate <= 5000 ? rate : null;
}
