import { Prisma } from '@prisma/client';
import { lockTenant } from '../common/tenant/lock-tenant';

/**
 * Returns the next invoice number of a tenant.
 *
 * Locks the tenant until the surrounding transaction ends: invoice creation is
 * serialized per tenant, so two invoices never get the same number.
 */
export async function nextInvoiceNumber(
  tx: Prisma.TransactionClient,
  tenantId: number,
): Promise<string> {
  await lockTenant(tx, tenantId);

  // Based on the highest number, not on a count, so that a missing invoice can
  // never lead to a number that is already taken.
  const prefix = `INV-${tenantId}-`;
  const [{ last }] = await tx.$queryRaw<[{ last: bigint | null }]>`
    SELECT MAX(SUBSTRING("invoiceNumber" FROM ${prefix.length + 1}::int)::bigint) AS "last"
    FROM "Invoice"
    WHERE "tenantId" = ${tenantId}
      AND "invoiceNumber" ~ ${`^${prefix}[0-9]{6,12}$`}`;

  return `${prefix}${String(Number(last ?? 0) + 1).padStart(6, '0')}`;
}
