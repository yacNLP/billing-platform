import type { InvoiceStatus } from "@/features/invoices/types";
import type { BillingInterval } from "@/features/plans/types";
import type { SubscriptionStatus } from "@/features/subscriptions/types";
import type { Locale } from "@/i18n/locale";

export type PortalAddress = {
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
};

export type PortalOverview = {
  company: { key: string; name: string; email: string; phone: string | null };
  customer: PortalAddress & {
    name: string;
    email: string;
    siren: string | null;
    vatNumber: string | null;
    country: string | null;
    locale: Locale;
  };
  canCancelSubscriptions: boolean;
  balances: {
    currency: string;
    amount: number;
    overdueAmount: number;
    invoices: number;
  }[];
  payment: {
    isAvailable: boolean;
    isTestMode: boolean;
    autoPay: {
      isEnabled: boolean;
      method: string | null;
      since: string | null;
    };
  };
};

/** For one period, without VAT. */
export type PortalPrice = { amount: number; discountAmount: number };

export type PortalSubscription = {
  id: number;
  productName: string;
  planName: string;
  status: SubscriptionStatus;
  isUpcoming: boolean;
  quantity: number;
  currency: string;
  interval: BillingInterval;
  intervalCount: number;
  price: PortalPrice;
  nextPrice: PortalPrice | null;
  startDate: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEnd: string | null;
  endedAt: string | null;
  cancelAtPeriodEnd: boolean;
  canCancel: boolean;
  canUndoCancellation: boolean;
};

export type PortalInvoice = {
  id: number;
  invoiceNumber: string;
  status: InvoiceStatus;
  currency: string;
  amountDue: number;
  remainingAmount: number;
  issuedAt: string;
  dueAt: string;
};

export type PortalInvoiceDetails = PortalInvoice & {
  amountExclTax: number | null;
  amountTax: number | null;
  amountPaid: number;
  amountCredited: number;
  canPay: boolean;
  isPaymentProcessing: boolean;
  isTestMode: boolean;
  /** Where to send a transfer. Null when it is paid online. */
  bankAccount: { iban: string; bic: string | null } | null;
  lines: {
    description: string;
    quantity: number;
    unitAmount: number;
    discountAmount: number;
    amount: number;
    vatRate: number | null;
  }[];
  creditNotes: {
    id: number;
    creditNoteNumber: string;
    amount: number;
    issuedAt: string;
  }[];
};

export type PortalMovement = {
  key: string;
  kind: "PAYMENT" | "REFUND";
  status: "SUCCESS" | "PENDING" | "FAILED" | "CANCELED";
  date: string;
  amount: number;
  currency: string;
  invoiceId: number;
  invoiceNumber: string;
};

export type PortalPage<T> = {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
