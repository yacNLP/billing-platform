import type { Discount, NewDiscount } from "@/features/subscriptions/types";
import type { I18n } from "@/i18n/create-i18n";
import { toMinorUnits } from "@/lib/money";

export type DiscountDraft = {
  kind: "NONE" | "RATE" | "AMOUNT";
  value: string;
  /** Empty: until it is ended. */
  periods: string;
};

export const NO_DISCOUNT: DiscountDraft = {
  kind: "NONE",
  value: "",
  periods: "",
};

/** Null when a field is wrong. */
export function toDiscount(
  { kind, value, periods }: DiscountDraft,
  currency: string,
): NewDiscount | null {
  const discount =
    kind === "RATE"
      ? toRate(value)
      : { amount: toMinorUnits(value, currency) ?? 0 };
  const count = /^\d*$/.test(periods.trim()) ? Number(periods) : -1;

  if (Object.values(discount)[0] === 0 || count < 0 || count > 120) {
    return null;
  }

  return { ...discount, ...(count > 0 ? { periods: count } : {}) };
}

/** "12,5" is 1250 basis points. 0 when it is not between 0 and 100. */
function toRate(value: string): { rate: number } {
  const match = /^(\d{1,2})(?:[.,](\d{1,2}))?$/.exec(value.trim());

  return {
    rate: match
      ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"))
      : 0,
  };
}

/** "10% until Mar 1, 2027", or "€5.00". */
export function formatDiscount(
  { amount, endsAt, rate }: Discount,
  currency: string,
  { formatDate, formatMoney, formatPercent, t }: I18n,
): string {
  const value =
    rate === null
      ? formatMoney(amount ?? 0, currency)
      : formatPercent(rate / 100);

  return endsAt
    ? t("{value} until {date}", { value, date: formatDate(endsAt) })
    : value;
}
