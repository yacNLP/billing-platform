import type { MessageKey } from "@/i18n/create-i18n";
import type { JobName, JobRunStatus } from "@/features/admin-jobs/types";

export const jobLabels: Record<JobName, MessageKey> = {
  "collect-payments": "Collect online payments",
  "mark-overdue-invoices": "Mark overdue invoices",
  "update-past-due-subscriptions": "Update past due subscriptions",
  "generate-due-invoices": "Generate due invoices",
  "expire-ended-subscriptions": "Expire ended subscriptions",
  "renew-due-subscriptions": "Renew due subscriptions",
  "send-invoices": "Send new invoices",
  "exchange-e-invoices": "Exchange electronic invoices",
  "send-reminders": "Send reminders",
  "record-mrr": "Record the MRR of the day",
};

export const jobStatusLabels: Record<JobRunStatus, MessageKey> = {
  QUEUED: "Waiting",
  RUNNING: "Running",
  SUCCEEDED: "Done",
  FAILED: "Failed",
};
