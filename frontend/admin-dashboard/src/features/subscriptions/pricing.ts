import { formatPricing } from "@/features/plans/pricing";
import type { Subscription } from "@/features/subscriptions/types";
import type { I18n } from "@/i18n/create-i18n";

/** The price agreed at the subscription, whatever the plan became. */
export function formatSubscriptionPricing(
  subscription: Pick<
    Subscription,
    | "amountSnapshot"
    | "currencySnapshot"
    | "intervalSnapshot"
    | "intervalCountSnapshot"
  >,
  i18n: I18n,
): string {
  return formatPricing(
    {
      amount: subscription.amountSnapshot,
      currency: subscription.currencySnapshot,
      interval: subscription.intervalSnapshot,
      intervalCount: subscription.intervalCountSnapshot,
    },
    i18n,
  );
}
