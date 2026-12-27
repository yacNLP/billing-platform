export type AccountingSettings = {
  salesJournal: string;
  bankJournal: string;
  customersAccount: string;
  salesAccount: string;
  salesAbroadAccount: string;
  taxAccount: string;
  bankAccount: string;
  onlinePaymentsAccount: string;
  feesAccount: string;
};

/** Days such as "2027-01-31", both included. */
export type AccountingPeriod = { from: string; to: string };
export type AccountingFormat = "FEC" | "CSV";

export type AccountingPreview = {
  currency: string;
  entries: number;
  total: number;
  accounts: { account: string; label: string; debit: number; credit: number }[];
  otherCurrencies: number;
  unknownFees: number;
  paidWithoutPayment: number;
  lastExport: { id: number; createdAt: string; isIdentical: boolean } | null;
};

export type AccountingExport = {
  id: number;
  startsOn: string;
  endsOn: string;
  format: AccountingFormat;
  currency: string;
  entries: number;
  total: number;
  filename: string;
  sha256: string;
  createdAt: string;
  createdBy: { id: number; email: string } | null;
};
