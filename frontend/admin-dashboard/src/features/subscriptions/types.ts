import type { AuditLogAction } from "@/features/audit-logs/types";
import type { CustomerSummary } from "@/features/customers/types";
import type {
  InvoiceStatus,
  RegularizationResolution,
} from "@/features/invoices/types";
import type { BillingInterval, PlanSummary } from "@/features/plans/types";
import type { OneOrTwo } from "@/lib/query-params";

export type { BillingInterval };

export type SubscriptionStatus =
  | "ACTIVE"
  | "CANCELED"
  | "EXPIRED"
  | "PAST_DUE"
  | "SUSPENDED";

export type SubscriptionsQueryParams = {
  status?: OneOrTwo<SubscriptionStatus>;
  search?: string;
  customerId?: number;
  planId?: number;
  page?: number;
  pageSize?: number;
};

export type Subscription = {
  id: number;
  tenantId: number;
  customerId: number;
  planId: number;
  customer: CustomerSummary;
  plan: PlanSummary;
  status: SubscriptionStatus;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  amountSnapshot: number;
  currencySnapshot: string;
  intervalSnapshot: BillingInterval;
  intervalCountSnapshot: number;
  startDate: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEnd: string | null;
  endedAt: string | null;
  /** A newer subscription exists: neither billed nor renewed any more. */
  /** Waits for a decision: neither billed nor renewed until then. */
  isReplaced: boolean;
  /** Recorded in advance: nothing is billed before its start date. */
  isUpcoming: boolean;
  createdAt: string;
  updatedAt: string;
};

export type SubscriptionsListResponse = {
  data: Subscription[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type BillingPeriod = {
  periodStart: string;
  periodEnd: string;
};

/** What is still due on the invoices of a subscription, in one currency. */
export type OutstandingDebt = {
  currency: string;
  amount: number;
  overdueAmount: number;
  invoices: number;
};

export type InvoiceSummary = BillingPeriod & {
  id: number;
  invoiceNumber: string;
  status: InvoiceStatus;
  amountDue: number;
  amountPaid: number;
  currency: string;
};

export type ServiceChangeParams = {
  id: number;
  effectiveAt: string;
};

export type ConfirmServiceChangeParams = ServiceChangeParams & {
  confirmation: string;
  note?: string;
};

type ServiceChangePreview = {
  effectiveAt: string;
  amount: number;
  currency: string;
  outstanding: OutstandingDebt[];
  confirmation: string;
};

export type SuspensionPreview = ServiceChangePreview & {
  periodsToBill: BillingPeriod[];
  /** Of the invoices issued on confirmation. Null when there is none. */
  paymentTermsDays: number | null;
  invoicesKept: InvoiceSummary[];
  invoicesToReview: InvoiceSummary[];
};

export type ResumptionPreview = ServiceChangePreview & {
  resultingStatus: SubscriptionStatus;
  currentPeriod: BillingPeriod;
  periodToBill: BillingPeriod | null;
  /** Of the invoice issued on confirmation. Null when there is none. */
  paymentTermsDays: number | null;
  laterPeriods: number;
  pendingRegularizations: InvoiceSummary[];
};

export type ReplacementParams = {
  customerId: number;
  productId: number;
};

export type ReplacementPreview = ReplacementParams & {
  subscriptions: {
    id: number;
    planName: string;
    status: SubscriptionStatus;
    currentPeriodEnd: string;
    unbilledPeriods: number;
    outstanding: OutstandingDebt[];
  }[];
  /** Null when there is nothing to replace. */
  confirmation: string | null;
};

export type SuspensionEndReason =
  | "RESUMED"
  | "CANCELED"
  | "EXPIRED"
  | "REPLACED";

export type SubscriptionHistory = {
  suspensions: {
    id: number;
    suspendedAt: string;
    suspendNote: string | null;
    endedAt: string | null;
    endReason: SuspensionEndReason | null;
    endNote: string | null;
    regularizations: {
      id: number;
      resolution: RegularizationResolution | null;
      invoice: InvoiceSummary;
    }[];
  }[];
  events: {
    id: number;
    action: AuditLogAction;
    statusBefore: SubscriptionStatus | null;
    statusAfter: SubscriptionStatus | null;
    effectiveAt: string;
  }[];
};
