export type MissingItem =
  | "SNAPSHOT"
  | "CURRENCY"
  | "VAT_REGIME"
  | "VAT_RATE"
  | "MIXED_ABROAD"
  | "NUMBER"
  | "SELLER_SIREN"
  | "SELLER_ADDRESS"
  | "SELLER_VAT_NUMBER"
  | "BUYER_SIREN"
  | "BUYER_ADDRESS"
  | "BUYER_VAT_NUMBER"
  | "PRICE"
  | "ELECTRONIC_ADDRESS";

export type EInvoicingAccount = {
  clientId: string;
  organizationId: string | null;
  electronicAddress: string | null;
  isAutomatic: boolean;
  sendsFrom: string;
  lastSyncAt: string | null;
};

export type EInvoicing = {
  /** Null when RevenueOps is not connected to any platform. */
  platform: { name: string; isLive: boolean } | null;
  account: EInvoicingAccount | null;
  missing: MissingItem[];
  customersToComplete: number;
};

export type EInvoicingAccountInput = {
  clientId: string;
  /** Absent to keep the current one. */
  clientSecret?: string;
  organizationId: string | null;
  electronicAddress: string | null;
  isAutomatic: boolean;
};

export type FlowStatus = "QUEUED" | "SENT" | "ACCEPTED" | "FAILED";

export type EInvoice = {
  missing: MissingItem[];
  canSend: boolean;
  statusCode: number | null;
  statusAt: string | null;
  sending: {
    status: FlowStatus;
    sentAt: string | null;
    error: string | null;
    nextAttemptAt: string | null;
  } | null;
  events: {
    id: number;
    code: number;
    reasons: {
      code: string | null;
      text: string | null;
      action: string | null;
    }[];
    occurredAt: string;
  }[];
  payments: {
    id: number;
    status: FlowStatus;
    createdAt: string;
    error: string | null;
  }[];
};

export type EInvoiceRef = { kind: "invoices" | "credit-notes"; id: number };
