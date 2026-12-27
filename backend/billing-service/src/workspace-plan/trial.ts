import { Prisma } from '@prisma/client';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Starts the free trial of a new workspace, with the offer that its owner chose
 * or the first one. While RevenueOps sells nothing, the workspace is a pilot.
 */
export async function startTrial(
  tx: Prisma.TransactionClient,
  tenantId: number,
  code: string | undefined,
): Promise<void> {
  const offers = await tx.offer.findMany({
    where: { isPublic: true },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, code: true, trialDays: true },
  });
  const offer = offers.find((each) => each.code === code) ?? offers[0];

  if (offer) {
    await tx.workspacePlan.create({
      data: {
        tenantId,
        offerId: offer.id,
        status: 'TRIALING',
        trialEndsAt: new Date(Date.now() + offer.trialDays * DAY_MS),
      },
    });
  }
}
