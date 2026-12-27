import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export type WorkspaceUsage = { customers: number; members: number };

/** An anonymized customer cannot be billed any more, so it does not count. */
export async function countUsage(
  tx: Prisma.TransactionClient,
  tenantId: number,
): Promise<WorkspaceUsage> {
  const [customers, memberships, invitations] = await Promise.all([
    tx.customer.count({ where: { tenantId, anonymizedAt: null } }),
    tx.membership.count({ where: { tenantId } }),
    tx.invitation.count({
      where: { tenantId, expiresAt: { gt: new Date() } },
    }),
  ]);

  return { customers, members: memberships + invitations };
}

/**
 * Refuses what the offer does not include. What is already there stays, even
 * above the limit. The caller must have locked the tenant, otherwise two
 * requests at once could both take the last place.
 */
export async function assertWithinLimits(
  tx: Prisma.TransactionClient,
  tenantId: number,
  added: Partial<WorkspaceUsage>,
): Promise<void> {
  const plan = await tx.workspacePlan.findUnique({
    where: { tenantId },
    select: { offer: { select: { maxCustomers: true, maxMembers: true } } },
  });
  const { maxCustomers = null, maxMembers = null } = plan?.offer ?? {};
  const limits = { customers: maxCustomers, members: maxMembers };

  if (
    (limits.customers === null || !added.customers) &&
    (limits.members === null || !added.members)
  ) {
    return;
  }

  const usage = await countUsage(tx, tenantId);

  for (const key of ['customers', 'members'] as const) {
    const limit = limits[key];

    if (limit !== null && added[key] && usage[key] + added[key] > limit) {
      throw new ConflictException(
        key === 'customers'
          ? `Your offer includes ${limit} customers at most`
          : `Your offer includes ${limit} members at most`,
      );
    }
  }
}
