import { Prisma } from '@prisma/client';

/**
 * PAST_DUE and SUSPENDED subscriptions whose customer has a newer subscription,
 * a situation that a version without the confirmation of replacements can
 * create. They are neither billed, reactivated nor resumed until an admin
 * decides, and nothing closes them automatically.
 */
export async function findReplacedSubscriptionIds(
  client: Prisma.TransactionClient,
  tenantId: number,
): Promise<number[]> {
  const rows = await client.$queryRaw<{ id: number }[]>`
    SELECT old."id"
    FROM "Subscription" old
    WHERE old."tenantId" = ${tenantId}
      AND old."status" IN ('PAST_DUE', 'SUSPENDED')
      AND EXISTS (
        SELECT 1
        FROM "Subscription" newer
        WHERE newer."tenantId" = old."tenantId"
          AND newer."customerId" = old."customerId"
          AND newer."id" > old."id"
      )`;

  return rows.map(({ id }) => id);
}
