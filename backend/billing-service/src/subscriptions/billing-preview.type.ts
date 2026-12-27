import type { SubscriptionStatus } from '@prisma/client';

export type PlannedInvoice = {
  periodStart: Date;
  periodEnd: Date;
  amount: number;
  currency: string;
};

export type BillingPreviewItem = {
  subscriptionId: number;
  customerId: number;
  status: SubscriptionStatus;
  /** Several periods are due: billed only by a confirmed catch-up. */
  isCatchUp: boolean;
  /** More periods remain after the maximum billed by one run. */
  hasMore: boolean;
  invoices: PlannedInvoice[];
  /** Periods that are renewed without an invoice, as one already covers them. */
  alreadyBilledPeriods: number;
  /** Why nothing can be billed, as when details are missing. */
  error: string | null;
  /** The company or the customer has details to complete first. */
  isIncomplete: boolean;
};

/** What a job would do, computed without writing anything. */
export type BillingPreview = {
  items: BillingPreviewItem[];
  /** Days until the due date of the invoices. */
  paymentTermsDays: number;
  totals: { currency: string; amount: number; invoices: number }[];
  confirmation: string;
};
