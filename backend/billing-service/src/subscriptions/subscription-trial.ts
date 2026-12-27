type TrialPeriod = {
  currentPeriodEnd: Date;
  trialEnd: Date | null;
};

/**
 * False for a subscription recorded in advance. Until its start date it is
 * neither billed nor counted in the revenue, and can still be canceled.
 */
export function hasStarted(
  { startDate }: { startDate: Date },
  now = new Date(),
): boolean {
  return startDate <= now;
}

/** True while the current period is the free trial, which is never billed. */
export function isTrialPeriod(subscription: TrialPeriod): boolean {
  return (
    subscription.trialEnd !== null &&
    subscription.currentPeriodEnd <= subscription.trialEnd
  );
}
