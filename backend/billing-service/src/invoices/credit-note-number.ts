import { NumberedDocument, Prisma } from '@prisma/client';
import { takeNumber } from '../numbering/take-number';

/** A sequence of its own, without gaps. Locks the tenant. */
export async function nextCreditNoteNumber(
  tx: Prisma.TransactionClient,
  tenantId: number,
  issuedAt: Date,
): Promise<string> {
  const chosen = await takeNumber(
    tx,
    tenantId,
    NumberedDocument.CREDIT_NOTE,
    issuedAt,
  );

  if (chosen) {
    return chosen;
  }

  const { lastCreditNoteNumber } = await tx.tenant.update({
    where: { id: tenantId },
    data: { lastCreditNoteNumber: { increment: 1 } },
    select: { lastCreditNoteNumber: true },
  });

  return `CN-${tenantId}-${String(lastCreditNoteNumber).padStart(6, '0')}`;
}
