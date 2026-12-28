import { NumberedDocument, Prisma } from '@prisma/client';
import { takeNumber } from '../numbering/take-number';

/**
 * Returns the next invoice number of a tenant.
 *
 * Locks the tenant until the surrounding transaction ends: invoice creation is
 * serialized per tenant, so two invoices never get the same number. A number
 * whose transaction is canceled is given again, so the sequence has no gap.
 */
export async function nextInvoiceNumber(
  tx: Prisma.TransactionClient,
  tenantId: number,
  issuedAt: Date,
): Promise<string> {
  const chosen = await takeNumber(
    tx,
    tenantId,
    NumberedDocument.INVOICE,
    issuedAt,
  );

  if (chosen) {
    return chosen;
  }

  // The last invoice also counts: a version without this counter may have issued
  // it, before or after a rollback.
  const prefix = `INV-${tenantId}-`;
  const [{ number }] = await tx.$queryRaw<[{ number: number }]>`
    UPDATE "Tenant"
    SET "lastInvoiceNumber" = 1 + GREATEST("lastInvoiceNumber", (
      SELECT SUBSTRING("invoiceNumber" FROM ${`^${prefix}([0-9]{6,9})$`})::int
      FROM "Invoice"
      WHERE "tenantId" = ${tenantId}
      ORDER BY "id" DESC
      LIMIT 1
    ))
    WHERE "id" = ${tenantId}
    RETURNING "lastInvoiceNumber" AS "number"`;

  return `${prefix}${String(number).padStart(6, '0')}`;
}
