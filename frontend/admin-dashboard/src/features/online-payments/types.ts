import type { InvoiceStatus } from "@/features/invoices/types";
import type { Locale } from "@/i18n/locale";

/** The Stripe account that receives the money of the company. */
export type PaymentAccount = {
  isAvailable: boolean;
  isTestMode: boolean;
  isConnected: boolean;
  stripeAccountId: string | null;
  detailsSubmitted: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
};

export type AutoPay = {
  isAutoPayEnabled: boolean;
  autoPaySince: string | null;
  paymentMethodType: string | null;
  paymentMethodLabel: string | null;
};

/** What the holder of the link of an invoice sees. */
export type PublicInvoice = {
  companyName: string;
  companyEmail: string | null;
  customerName: string;
  locale: Locale;
  invoiceNumber: string;
  status: InvoiceStatus;
  currency: string;
  amountDue: number;
  amountPaid: number;
  amountCredited: number;
  remainingAmount: number;
  issuedAt: string;
  dueAt: string;
  isPaymentProcessing: boolean;
  canPay: boolean;
  isTestMode: boolean;
  /** Where they see all their invoices. Null when the company has no portal. */
  portalUrl: string | null;
  autoPay: { isEnabled: boolean; method: string | null };
};
