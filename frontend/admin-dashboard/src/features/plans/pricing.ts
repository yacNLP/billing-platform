import type { BillingInterval } from "@/features/plans/types";
import type { I18n, MessageKey } from "@/i18n/create-i18n";

const intervalKeys: Record<BillingInterval, MessageKey> = {
  DAY: "day|{count} days",
  WEEK: "week|{count} weeks",
  MONTH: "month|{count} months",
  YEAR: "year|{count} years",
};

/** "month", or "3 months". */
export function formatInterval(
  interval: BillingInterval,
  intervalCount: number,
  { t }: I18n,
): string {
  return t(intervalKeys[interval], { count: intervalCount });
}

export function formatPricing(
  {
    amount,
    currency,
    interval,
    intervalCount,
  }: {
    amount: number;
    currency: string;
    interval: BillingInterval;
    intervalCount: number;
  },
  i18n: I18n,
): string {
  return `${i18n.formatMoney(amount, currency)} / ${formatInterval(interval, intervalCount, i18n)}`;
}
