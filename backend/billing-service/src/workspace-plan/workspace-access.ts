import type { WorkspacePlan } from '@prisma/client';

const DAY_MS = 24 * 60 * 60 * 1000;
/** After an unpaid renewal, the time to correct a payment method. */
export const GRACE_DAYS = 14;

export type ReadOnlyReason = 'TRIAL_ENDED' | 'UNPAID' | 'ENDED';

export type WorkspaceAccess = {
  /** Everything is still there and can be read and exported. */
  isReadOnly: boolean;
  /** Why it is read-only, or why it will be. */
  reason: ReadOnlyReason | null;
  readOnlyFrom: Date | null;
};

export type AccessPlan = Pick<
  WorkspacePlan,
  'endedAt' | 'pastDueSince' | 'status' | 'stripeSubscriptionId' | 'trialEndsAt'
>;

/** Without a plan, a workspace is a pilot: nothing limits it. */
export function getWorkspaceAccess(
  plan: AccessPlan | null | undefined,
  now = new Date(),
): WorkspaceAccess {
  const end = plan ? findEnd(plan) : null;

  return end
    ? { ...end, isReadOnly: end.readOnlyFrom <= now }
    : { isReadOnly: false, reason: null, readOnlyFrom: null };
}

function findEnd(
  plan: AccessPlan,
): { reason: ReadOnlyReason; readOnlyFrom: Date } | null {
  switch (plan.status) {
    case 'TRIALING':
      // With a subscription, the end of the trial is its first payment.
      return plan.trialEndsAt && !plan.stripeSubscriptionId
        ? { reason: 'TRIAL_ENDED', readOnlyFrom: plan.trialEndsAt }
        : null;
    case 'PAST_DUE':
      return {
        reason: 'UNPAID',
        readOnlyFrom: new Date(
          (plan.pastDueSince ?? new Date()).getTime() + GRACE_DAYS * DAY_MS,
        ),
      };
    case 'ENDED':
      return { reason: 'ENDED', readOnlyFrom: plan.endedAt ?? new Date(0) };
    default:
      return null;
  }
}
