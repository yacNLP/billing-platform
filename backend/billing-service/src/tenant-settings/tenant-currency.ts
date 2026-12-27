import type { Prisma } from '@prisma/client';

export const DEFAULT_CURRENCY = 'EUR';

/**
 * A workspace bills in one currency, so that its totals mean something. The
 * currency is still stored on each plan, subscription and invoice.
 */
export async function getTenantCurrency(
  client: Prisma.TransactionClient,
  tenantId: number,
): Promise<string> {
  const settings = await client.tenantSettings.findUnique({
    where: { tenantId },
    select: { defaultCurrency: true },
  });

  return settings?.defaultCurrency ?? DEFAULT_CURRENCY;
}
