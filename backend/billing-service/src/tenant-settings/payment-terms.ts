import type { Prisma } from '@prisma/client';

export const DEFAULT_PAYMENT_TERMS_DAYS = 30;

/** Days between the issue of an invoice and its due date. */
export async function getPaymentTermsDays(
  client: Prisma.TransactionClient,
  tenantId: number,
): Promise<number> {
  const settings = await client.tenantSettings.findUnique({
    where: { tenantId },
    select: { paymentTerms: true },
  });

  return settings?.paymentTerms ?? DEFAULT_PAYMENT_TERMS_DAYS;
}
