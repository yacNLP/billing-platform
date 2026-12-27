import type { BillingInterval } from "@/features/plans/types";
import { formatMoney } from "@/lib/money";

/** "month", or "3 months". */
export function formatInterval(
  interval: BillingInterval,
  intervalCount: number,
): string {
  const label = interval.toLowerCase();

  return intervalCount === 1 ? label : `${intervalCount} ${label}s`;
}

export function formatPricing({
  amount,
  currency,
  interval,
  intervalCount,
}: {
  amount: number;
  currency: string;
  interval: BillingInterval;
  intervalCount: number;
}): string {
  return `${formatMoney(amount, currency)} / ${formatInterval(interval, intervalCount)}`;
}
