// The same lists as the API, which stores the amounts in minor units.
const WITHOUT_SUBUNIT = new Set(
  "BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF".split(" "),
);
const WITH_THREE_DIGITS = new Set("BHD IQD JOD KWD LYD OMR TND".split(" "));

function minorUnitDigits(currency: string): number {
  if (WITHOUT_SUBUNIT.has(currency)) {
    return 0;
  }

  return WITH_THREE_DIGITS.has(currency) ? 3 : 2;
}

/** 4900 is "49.00" in euros and "4900" in yens. */
export function toAmountInput(minorUnits: number, currency: string): string {
  const digits = minorUnitDigits(currency);

  return (minorUnits / 10 ** digits).toFixed(digits);
}

export function formatMoney(minorUnits: number, currency: string): string {
  return `${toAmountInput(minorUnits, currency)} ${currency}`;
}

/** Null when it is not a positive amount that the currency can represent. */
export function toMinorUnits(input: string, currency: string): number | null {
  const digits = minorUnitDigits(currency);
  const match = /^(\d+)(?:[.,](\d+))?$/.exec(input.trim());

  if (!match || (match[2] ?? "").length > digits) {
    return null;
  }

  const amount = Number(match[1] + (match[2] ?? "").padEnd(digits, "0"));

  return amount > 0 && Number.isSafeInteger(amount) ? amount : null;
}
