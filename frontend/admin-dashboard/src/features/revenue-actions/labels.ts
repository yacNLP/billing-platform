import type { MessageKey } from "@/i18n/create-i18n";
import type { RevenueActionType } from "@/features/revenue-actions/types";

export const revenueActionTypeLabels: Record<RevenueActionType, MessageKey> = {
  OVERDUE_INVOICE: "Overdue invoice",
  INVOICE_REGULARIZATION: "Invoice to regularize",
  SUSPENSION_DECISION: "Suspension decision",
  PAST_DUE_SUBSCRIPTION: "Past due subscription",
  REPLACED_SUBSCRIPTION: "Replaced subscription",
  READY_TO_RESUME: "Ready to resume",
  BILLING_CATCH_UP: "Billing catch-up",
  REFUND_DUE: "Refund due",
  PAYMENT_DISPUTE: "Contested payment",
  E_INVOICE: "Electronic invoice",
  INCOMPLETE_DETAILS: "Missing details",
  FAILED_JOB: "Failed job",
  CUSTOMER_CANCELLATION: "Ended by the customer",
  FAILED_PAYMENT: "Failed payment",
};
