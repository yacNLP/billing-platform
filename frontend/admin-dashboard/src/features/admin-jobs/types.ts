import type { SubscriptionStatus } from "@/features/subscriptions/types";

export type JobSummary = {
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
};

export type BillingPreviewItem = {
  subscriptionId: number;
  status: SubscriptionStatus;
  /** Several periods are due: billed only by a confirmed catch-up. */
  isCatchUp: boolean;
  /** More periods remain after the maximum billed by one run. */
  hasMore: boolean;
  invoices: {
    periodStart: string;
    periodEnd: string;
    amount: number;
    currency: string;
  }[];
  alreadyBilledPeriods: number;
  error: string | null;
};

/** What a billing job would do. */
export type BillingPreview = {
  items: BillingPreviewItem[];
  /** Days until the due date of the invoices. */
  paymentTermsDays: number;
  totals: { currency: string; amount: number; invoices: number }[];
  confirmation: string;
};
