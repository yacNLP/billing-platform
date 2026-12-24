import { Prisma } from '@prisma/client';

/**
 * Serializes "check, then write" operations of one tenant.
 *
 * The tenant row stays locked until the surrounding transaction ends. NO KEY
 * UPDATE does not block inserts that only reference the tenant, so unrelated
 * writes of the same tenant are not slowed down.
 */
export async function lockTenant(
  tx: Prisma.TransactionClient,
  tenantId: number,
): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Tenant" WHERE "id" = ${tenantId} FOR NO KEY UPDATE`;
}
