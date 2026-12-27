import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { BILLED_STATUSES } from '../subscriptions/subscription-billing.service';
import { TERMS } from '../subscriptions/subscription-terms';

const INCLUDED = {
  ...TERMS,
  plan: { select: { name: true } },
  customer: { select: { locale: true } },
} satisfies Prisma.SubscriptionInclude;

export type ChangeableSubscription = Prisma.SubscriptionGetPayload<{
  include: typeof INCLUDED;
}>;

/** A subscription whose price can change. The tenant must be locked. */
export async function findChangeable(
  tx: Prisma.TransactionClient,
  tenantId: number,
  id: number,
): Promise<ChangeableSubscription> {
  const subscription = await tx.subscription.findFirst({
    where: { id, tenantId },
    include: INCLUDED,
  });

  if (!subscription) {
    throw new NotFoundException(`Subscription with id=${id} not found`);
  }

  if (!BILLED_STATUSES.includes(subscription.status)) {
    throw new ConflictException(
      `A subscription with status ${subscription.status} cannot be changed`,
    );
  }

  if (subscription.isReplaced) {
    throw new ConflictException(
      'This subscription was replaced by a newer one. Cancel it or keep it first.',
    );
  }

  // The change would also apply to periods that were not billed in time.
  if (subscription.currentPeriodEnd <= new Date()) {
    throw new ConflictException(
      'The current period is over: run the renewals first',
    );
  }

  return subscription;
}

export function assertRenews({
  cancelAtPeriodEnd,
}: ChangeableSubscription): void {
  if (cancelAtPeriodEnd) {
    throw new ConflictException(
      'This subscription is set not to renew: it has no next period',
    );
  }
}
