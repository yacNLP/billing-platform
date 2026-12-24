type TrialPeriod = {
  currentPeriodEnd: Date;
  trialEnd: Date | null;
};

/** True while the current period is the free trial, which is never billed. */
export function isTrialPeriod(subscription: TrialPeriod): boolean {
  return (
    subscription.trialEnd !== null &&
    subscription.currentPeriodEnd <= subscription.trialEnd
  );
}
