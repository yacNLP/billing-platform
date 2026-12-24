import { Prisma } from '@prisma/client';

/**
 * PAST_DUE subscriptions whose customer has a newer subscription, a situation
 * that could be created before replacements had to be confirmed. They are
 * neither billed nor reactivated until an admin decides, and nothing closes
 * them automatically.
 */
export async function findReplacedSubscriptionIds(
  client: Prisma.TransactionClient,
  tenantId: number,
): Promise<number[]> {
  const rows = await client.$queryRaw<{ id: number }[]>`
    SELECT old."id"
    FROM "Subscription" old
    WHERE old."tenantId" = ${tenantId}
      AND old."status" = 'PAST_DUE'
      AND EXISTS (
        SELECT 1
        FROM "Subscription" newer
        WHERE newer."tenantId" = old."tenantId"
          AND newer."customerId" = old."customerId"
          AND newer."id" > old."id"
      )`;

  return rows.map(({ id }) => id);
}
