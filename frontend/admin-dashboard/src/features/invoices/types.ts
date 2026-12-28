import type { CustomerSummary } from "@/features/customers/types";
import type { Payment } from "@/features/payments/types";
import type { Subscription } from "@/features/subscriptions/types";
import type { OneOrTwo } from "@/lib/query-params";

export type InvoiceEmail = {
  id: number;
  kind: "invoice" | "invoice_reminder" | "payment_failure" | "portal_access";
  recipient: string;
  subject: string;
  status: "PENDING" | "SENT" | "SKIPPED" | "FAILED";
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
};

/** The portal has no invoice. */
export type CustomerEmail = InvoiceEmail & {
  invoice: { id: number; invoiceNumber: string } | null;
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
  /** Null for a one-off invoice. */
  subscriptionId: number | null;
  customerId: number;
  customer: CustomerSummary;
  subscription: Pick<
    Subscription,
    | "id"
    | "status"
    | "amountSnapshot"
    | "quantity"
    | "currencySnapshot"
    | "intervalSnapshot"
    | "intervalCountSnapshot"
    | "plan"
  > | null;
  invoiceNumber: string;
  status: InvoiceStatus;
  currency: string;
  /** The total, VAT included. */
  amountDue: number;
  /** Null when the VAT is not specified. */
  amountExclTax: number | null;
  amountTax: number | null;
  /** Payments, less what was given back. */
  amountPaid: number;
  amountCredited: number;
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
  voidedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type InvoiceLine = {
  id: number;
  description: string;
  quantity: number;
  unitAmount: number;
  /** Already taken off the amount. */
  discountAmount: number;
  amount: number;
  /** In basis points: 2000 is 20%. */
  vatRate: number | null;
};

export type CreditNote = {
  id: number;
  creditNoteNumber: string;
  reason: string;
  amount: number;
  issuedAt: string;
  lines: { invoiceLineId: number | null; amount: number }[];
};

export type Refund = {
  id: number;
  amount: number;
  reason: string;
  reference: string | null;
  refundedAt: string;
  canceledAt: string | null;
  cancelReason: string | null;
  /** Null when the money was given back outside RevenueOps. */
  onlineStatus: "PENDING" | "SUCCEEDED" | null;
};

export type OnlinePayment = {
  origin: "PAGE" | "AUTOMATIC";
  status: "OPEN" | "PROCESSING" | "SUCCEEDED" | "FAILED" | "CANCELED";
  amount: number;
  paymentMethodType: string | null;
  feeAmount: number | null;
  createdAt: string;
};

export type PaymentDispute = {
  id: number;
  /** As Stripe names it. */
  status: string;
  amount: number;
  respondBy: string | null;
};

type Party = {
  name: string;
  addressLine1: string | null;
  city: string | null;
  country: string | null;
  siren: string | null;
  vatNumber: string | null;
};

export type InvoiceDetails = Invoice & {
  lines: InvoiceLine[];
  creditNotes: CreditNote[];
  payments: (Omit<Payment, "invoice"> & {
    onlinePayment: OnlinePayment | null;
    disputes: PaymentDispute[];
  })[];
  /** In progress: open on a payment page, or on its way from the bank. */
  onlinePayments: OnlinePayment[];
  refunds: Refund[];
  /** The seller and the buyer on the day of the issue. */
  snapshot: { seller: Party; buyer: Party } | null;
};

export type NewInvoiceLine = Pick<
  InvoiceLine,
  "description" | "quantity" | "unitAmount"
> & { discountAmount?: number; vatRate?: number };

export type CreditNoteRequest = {
  lines?: { invoiceLineId: number; amount: number }[];
  /** For the invoices without lines. */
  amount?: number;
};

export type CreditNotePreview = {
  amountExclTax: number | null;
  amountTax: number | null;
  amount: number;
  remainingAfter: number;
};

export type InvoicesListResponse = {
  data: Invoice[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type RegularizationResolution =
  "KEPT_DUE" | "VOIDED" | "HANDLED_EXTERNALLY";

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

/** What to complete before an invoice can be issued. */
export type InvoiceRequirements = {
  canIssue: boolean;
  missing: { seller: string[]; customer: string[] };
};
