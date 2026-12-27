import type { SubscriptionStatus } from "@/features/subscriptions/types";

export type JobName =
  | "collect-payments"
  | "mark-overdue-invoices"
  | "update-past-due-subscriptions"
  | "generate-due-invoices"
  | "expire-ended-subscriptions"
  | "renew-due-subscriptions"
  | "send-invoices"
  | "exchange-e-invoices"
  | "send-reminders"
  | "record-mrr";

export type JobRunStatus = "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED";

/** A long run is answered before its end: it goes on without the request. */
export type JobRun = {
  id: number;
  job: JobName;
  trigger: "MANUAL" | "SCHEDULE";
  status: JobRunStatus;
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};

export type JobRunsQueryParams = {
  page: number;
  pageSize: number;
  status?: JobRunStatus;
};

export type JobRunsResponse = {
  data: JobRun[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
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
