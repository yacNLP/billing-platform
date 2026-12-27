import { Prisma } from '@prisma/client';

/** A sequence of its own, without gaps. The tenant must be locked. */
export async function nextCreditNoteNumber(
  tx: Prisma.TransactionClient,
  tenantId: number,
): Promise<string> {
  const { lastCreditNoteNumber } = await tx.tenant.update({
    where: { id: tenantId },
    data: { lastCreditNoteNumber: { increment: 1 } },
    select: { lastCreditNoteNumber: true },
  });

  return `CN-${tenantId}-${String(lastCreditNoteNumber).padStart(6, '0')}`;
}
