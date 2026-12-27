import { Prisma } from '@prisma/client';

export const DEFAULT_SUSPENSION_DECISION_DAYS = 15;

/** From this delay, a late payment calls for a decision on the service. */
export async function getSuspensionDecisionDays(
  client: Prisma.TransactionClient,
  tenantId: number,
): Promise<number> {
  const settings = await client.tenantSettings.findUnique({
    where: { tenantId },
    select: { suspensionDecisionDays: true },
  });

  return settings?.suspensionDecisionDays ?? DEFAULT_SUSPENSION_DECISION_DAYS;
}
