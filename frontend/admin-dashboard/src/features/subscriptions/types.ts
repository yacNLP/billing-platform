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
  "ACTIVE" | "CANCELED" | "EXPIRED" | "PAST_DUE" | "SUSPENDED";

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
  /** The customer asked for it, from the portal. */
  isCanceledByCustomer: boolean;
  canceledAt: string | null;
  /** Of one unit, without VAT. */
  amountSnapshot: number;
  quantity: number;
  currencySnapshot: string;
  intervalSnapshot: BillingInterval;
  intervalCountSnapshot: number;
  startDate: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEnd: string | null;
  endedAt: string | null;
  /** Waits for a decision: neither billed nor renewed until then. */
  isReplaced: boolean;
  /** Recorded in advance: nothing is billed before its start date. */
  isUpcoming: boolean;
  /** Of the current period, or of the first paid one, without VAT. */
  price: PeriodPrice;
  /** Null when the subscription will not renew. */
  nextPrice: PeriodPrice | null;
  /** The change that waits for the next period, if any. */
  changes: WaitingChange[];
  /** Of the current period, and of the next ones. */
  discounts: Discount[];
  createdAt: string;
  updatedAt: string;
};

export type PeriodPrice = {
  unitAmount: number;
  quantity: number;
  discountAmount: number;
  amount: number;
};

type ChangedTerms = {
  id: number;
  plan: PlanSummary;
  quantity: number;
  amount: number;
  interval: BillingInterval;
  intervalCount: number;
};

export type WaitingChange = ChangedTerms;

export type Discount = {
  id: number;
  /** In basis points. */
  rate: number | null;
  amount: number | null;
  startsAt: string;
  endsAt: string | null;
};

/** Either a rate or an amount. */
export type NewDiscount = {
  rate?: number;
  amount?: number;
  periods?: number;
};

/** What a change of plan or quantity did, or will do. */
export type SubscriptionChange = ChangedTerms & {
  fromPlan: PlanSummary;
  fromQuantity: number;
  fromAmount: number;
  fromInterval: BillingInterval;
  fromIntervalCount: number;
  appliedAt: string | null;
  effectiveAt: string | null;
  canceledAt: string | null;
  createdAt: string;
  invoices: { id: number; invoiceNumber: string; amountDue: number }[];
  creditNotes: {
    id: number;
    invoiceId: number;
    creditNoteNumber: string;
    amount: number;
  }[];
};

export type ChangeParams = {
  id: number;
  planId?: number;
  quantity?: number;
  when: "NOW" | "NEXT_PERIOD";
};

type PreviewedTerms = PeriodPrice & {
  planId: number;
  planName: string;
  interval: BillingInterval;
  intervalCount: number;
};

export type ChangePreview = {
  when: ChangeParams["when"];
  currency: string;
  before: PreviewedTerms;
  after: PreviewedTerms;
  proration: {
    effectiveAt: string;
    remainingDays: number;
    totalDays: number;
    amount: number;
  } | null;
  invoice: { amount: number; paymentTermsDays: number } | null;
  creditNotes: {
    invoiceId: number;
    invoiceNumber: string;
    amount: number;
    toRefund: number;
  }[];
  notCredited: number;
  nothingBilled: "TRIAL" | "NOT_STARTED" | "NO_INVOICE" | null;
  nextPeriod: { startsAt: string; amount: number } | null;
  replacedChangeId: number | null;
  confirmation: string;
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

/** The amount includes the VAT. */
export type BilledPeriod = BillingPeriod & { amount: number };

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
  currency: string;
  outstanding: OutstandingDebt[];
  confirmation: string;
};

export type SuspensionPreview = ServiceChangePreview & {
  periodsToBill: BilledPeriod[];
  /** Of the invoices issued on confirmation. Null when there is none. */
  paymentTermsDays: number | null;
  invoicesKept: InvoiceSummary[];
  invoicesToReview: InvoiceSummary[];
};

export type ResumptionPreview = ServiceChangePreview & {
  resultingStatus: SubscriptionStatus;
  currentPeriod: BillingPeriod;
  periodToBill: BilledPeriod | null;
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
  "RESUMED" | "CANCELED" | "EXPIRED" | "REPLACED";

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
