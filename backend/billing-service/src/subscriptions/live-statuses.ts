import { Prisma, SubscriptionStatus } from '@prisma/client';

/** Every status except the final ones. */
export const LIVE_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.PAST_DUE,
  SubscriptionStatus.SUSPENDED,
];

/** What a contract is about: a customer has one live subscription for each. */
export type Contract = { customerId: number; productId: number };

/**
 * The live subscription of a contract. The database allows only one
 * (Subscription_one_live_per_product_key), the replaced ones aside.
 */
export function liveContract(
  tenantId: number,
  { customerId, productId }: Contract,
) {
  return {
    tenantId,
    customerId,
    productId,
    status: { in: LIVE_STATUSES },
  } satisfies Prisma.SubscriptionWhereInput;
}
