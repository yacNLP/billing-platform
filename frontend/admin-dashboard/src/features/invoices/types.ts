import type { CustomerSummary } from "@/features/customers/types";
import type { Subscription } from "@/features/subscriptions/types";
import type { OneOrTwo } from "@/lib/query-params";

export type InvoiceEmail = {
  id: number;
  recipient: string;
  status: "PENDING" | "SENT" | "SKIPPED" | "FAILED";
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
};

export type SendInvoiceEmailResult = {
  sent: boolean;
  status: InvoiceEmail["status"];
  provider: "noop" | "file" | "resend";
  recipient: string;
};

export type InvoiceStatus = "ISSUED" | "PAID" | "VOID" | "OVERDUE";

export type InvoicesQueryParams = {
  status?: OneOrTwo<InvoiceStatus>;
  search?: string;
  customerId?: number;
  subscriptionId?: number;
  page?: number;
  pageSize?: number;
};

export type Invoice = {
  id: number;
  tenantId: number;
  subscriptionId: number;
  customerId: number;
  customer: CustomerSummary;
  subscription: Pick<
    Subscription,
    | "id"
    | "status"
    | "amountSnapshot"
    | "currencySnapshot"
    | "intervalSnapshot"
    | "intervalCountSnapshot"
    | "plan"
  >;
  invoiceNumber: string;
  status: InvoiceStatus;
  currency: string;
  amountDue: number;
  amountPaid: number;
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
  voidedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type InvoicesListResponse = {
  data: Invoice[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type RegularizationResolution =
  | "KEPT_DUE"
  | "VOIDED"
  | "HANDLED_EXTERNALLY";

export type InvoiceRegularization = {
  id: number;
  /** Null until an admin decides. */
  resolution: RegularizationResolution | null;
  note: string | null;
  suspension: {
    subscriptionId: number;
    suspendedAt: string;
    endedAt: string | null;
  };
};
