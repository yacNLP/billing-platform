import { formatPricing } from "@/features/plans/pricing";
import type { Subscription } from "@/features/subscriptions/types";

/** The price agreed at the subscription, whatever the plan became. */
export function formatSubscriptionPricing(
  subscription: Pick<
    Subscription,
    | "amountSnapshot"
    | "currencySnapshot"
    | "intervalSnapshot"
    | "intervalCountSnapshot"
  >,
): string {
  return formatPricing({
    amount: subscription.amountSnapshot,
    currency: subscription.currencySnapshot,
    interval: subscription.intervalSnapshot,
    intervalCount: subscription.intervalCountSnapshot,
  });
}
