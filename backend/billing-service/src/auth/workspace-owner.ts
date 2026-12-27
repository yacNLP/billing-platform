import type { Prisma } from '@prisma/client';

/**
 * A workspace created by an older version, or by a script, can have no owner.
 * Its admins then share the rights of the owner.
 */
export async function isEffectiveOwner(
  client: Prisma.TransactionClient,
  tenantId: number,
  member: { isOwner: boolean; role: string },
): Promise<boolean> {
  if (member.isOwner || member.role !== 'ADMIN') {
    return member.isOwner;
  }

  return (
    (await client.membership.count({ where: { tenantId, isOwner: true } })) ===
    0
  );
}
