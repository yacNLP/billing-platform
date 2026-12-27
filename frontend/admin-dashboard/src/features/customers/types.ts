import type { InvoiceStatus } from "@/features/invoices/types";
import type { Subscription } from "@/features/subscriptions/types";

export type CustomerSummary = {
  id: number;
  name: string;
  email: string;
};

/** What a customer owes and paid, in one currency. */
export type CustomerBalance = {
  currency: string;
  paid: number;
  due: number;
  /** The part of what is due whose date has passed. */
  overdue: number;
  /** Paid in excess of what was billed. */
  toRefund: number;
};

export type CustomerActivity = {
  subscriptions: number;
  /** The most recent ones, 50 at most. */
  liveSubscriptions: Omit<
    Subscription,
    "customer" | "isReplaced" | "isUpcoming"
  >[];
  invoices: Record<InvoiceStatus, number>;
  balances: CustomerBalance[];
};

export type VatTreatment = "DOMESTIC" | "REVERSE_CHARGE" | "OUTSIDE_EU";

export type CustomerInput = {
  name: string;
  email: string;
  siren: string | null;
  vatNumber: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
  /** ISO 3166, 2 letters. */
  country: string | null;
  vatTreatment: VatTreatment;
  /** Where its electronic invoices go, when it is not its SIREN. */
  electronicAddress: string | null;
  /** Of the documents and emails that they receive. */
  locale: "fr" | "en";
  /** Whether they get the automatic reminders. */
  areRemindersEnabled: boolean;
};

export type Customer = CustomerInput & {
  id: number;
  /** Their identity was erased. */
  anonymizedAt: string | null;
  createdAt: string;
};

export type CustomersImportReport = {
  created: number;
  /** Already there: they are not changed. */
  existing: number;
  invalid: number;
  problems: { line: number; message: string }[];
  ignoredColumns: string[];
  isDryRun: boolean;
};

export type CustomersQueryParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: "name" | "email" | "createdAt";
  order?: "asc" | "desc";
};

export type CustomersListResponse = {
  data: Customer[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

/** To the customer portal of the company. */
export type PortalAccess = {
  isPortalEnabled: boolean;
  /** An admin removed it: sending a link gives it back. */
  isBlocked: boolean;
  /** Of the browsers that are signed in now. */
  sessions: { createdAt: string; expiresAt: string }[];
};

export type SentPortalAccess = {
  recipient: string;
  /** Only when the server sends no email: to hand over another way. */
  url: string | null;
};
