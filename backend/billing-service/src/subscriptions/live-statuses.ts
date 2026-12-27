import { SubscriptionStatus } from '@prisma/client';

/** Every status except the final ones. */
export const LIVE_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.PAST_DUE,
  SubscriptionStatus.SUSPENDED,
];
