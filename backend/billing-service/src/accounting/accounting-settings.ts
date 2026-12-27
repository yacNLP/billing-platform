import type { AccountingSettings, Prisma } from '@prisma/client';

export type AccountingSettingsView = Omit<
  AccountingSettings,
  'id' | 'tenantId' | 'createdAt' | 'updatedAt'
>;

/** Of the French chart of accounts. Each accountant has their own. */
export const DEFAULT_ACCOUNTS: AccountingSettingsView = {
  salesJournal: 'VT',
  bankJournal: 'BQ',
  customersAccount: '411000',
  salesAccount: '706000',
  salesAbroadAccount: '706000',
  taxAccount: '445710',
  bankAccount: '512000',
  onlinePaymentsAccount: '517000',
  feesAccount: '627000',
};

export async function getAccountingSettings(
  client: Prisma.TransactionClient,
  tenantId: number,
): Promise<AccountingSettingsView> {
  const found = await client.accountingSettings.findUnique({
    where: { tenantId },
    omit: { id: true, tenantId: true, createdAt: true, updatedAt: true },
  });

  return found ?? DEFAULT_ACCOUNTS;
}
