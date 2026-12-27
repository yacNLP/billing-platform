export type RevenueActionSeverity = "HIGH" | "MEDIUM" | "LOW";

export type RevenueActionType =
  | "OVERDUE_INVOICE"
  | "PAST_DUE_SUBSCRIPTION"
  | "FAILED_PAYMENT"
  | "SUSPENSION_DECISION"
  | "READY_TO_RESUME"
  | "INVOICE_REGULARIZATION"
  | "REPLACED_SUBSCRIPTION"
  | "BILLING_CATCH_UP"
  | "REFUND_DUE"
  | "PAYMENT_DISPUTE"
  | "E_INVOICE"
  | "INCOMPLETE_DETAILS"
  | "FAILED_JOB"
  | "CUSTOMER_CANCELLATION";

export type RevenueActionEntityType =
  "invoice" | "subscription" | "admin_job" | "customer" | "tenant_settings";

export type RevenueActionsQueryParams = {
  page?: number;
  pageSize?: number;
  severity?: RevenueActionSeverity;
  type?: RevenueActionType;
};

export type RevenueAction = {
  key: string;
  severity: RevenueActionSeverity;
  type: RevenueActionType;
  title: string;
  description: string;
  entityType: RevenueActionEntityType;
  entityId: number;
  amount?: number;
  currency?: string;
  suggestedAction: string;
  createdFromRule: string;
  metadata?: Record<string, unknown>;
};

export type RevenueActionsListResponse = {
  data: RevenueAction[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
