import type { Subscription } from "@/features/subscriptions/types";

/** True while the current period is the free trial, which is never billed. */
export function isInTrial(
  subscription: Subscription,
): subscription is Subscription & { trialEnd: string } {
  return (
    subscription.status === "ACTIVE" &&
    subscription.trialEnd !== null &&
    subscription.currentPeriodEnd <= subscription.trialEnd
  );
}
