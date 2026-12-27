import { Prisma } from '@prisma/client';
import { getTenantCurrency } from '../tenant-settings/tenant-currency';

export type ReportCurrency = {
  /** The one of the amounts. */
  currency: string;
  /** All those that the company used, to choose another one. */
  currencies: string[];
};

/** Amounts in several currencies are never added up: a report has one. */
export async function getReportCurrency(
  client: Prisma.TransactionClient,
  tenantId: number,
  asked?: string,
): Promise<ReportCurrency> {
  const used = await client.$queryRaw<{ currency: string }[]>`
    SELECT "currencySnapshot" AS currency FROM "Subscription"
    WHERE "tenantId" = ${tenantId}
    UNION
    SELECT "currency" FROM "Invoice" WHERE "tenantId" = ${tenantId}
    ORDER BY 1`;
  const usual = await getTenantCurrency(client, tenantId);
  const currencies = used.map(({ currency }) => currency);

  if (currencies.length === 0) {
    currencies.push(usual);
  }

  return {
    // Older data can have none in the currency of the company.
    currency: asked ?? (currencies.includes(usual) ? usual : currencies[0]),
    currencies,
  };
}
