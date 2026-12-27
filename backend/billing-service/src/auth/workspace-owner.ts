import type { Prisma } from '@prisma/client';

/**
 * A workspace created by an older version, or by a script, can have no owner.
 * Its admins then share the rights of the owner.
 */
export async function isEffectiveOwner(
  client: Prisma.TransactionClient,
  tenantId: number,
  user: { isOwner: boolean; role: string },
): Promise<boolean> {
  if (user.isOwner || user.role !== 'ADMIN') {
    return user.isOwner;
  }

  return (
    (await client.user.count({ where: { tenantId, isOwner: true } })) === 0
  );
}
