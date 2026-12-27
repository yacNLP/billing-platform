import type {
  EInvoice,
  FlowStatus,
  MissingItem,
} from "@/features/e-invoicing/types";
import type { MessageKey } from "@/i18n/create-i18n";

export const missingItemLabels: Record<MissingItem, MessageKey> = {
  SNAPSHOT: "it is older than the legal mentions of RevenueOps",
  CURRENCY: "it is not in euros",
  VAT_REGIME: "the VAT regime of your company",
  VAT_RATE: "a VAT rate that the platforms accept",
  MIXED_ABROAD:
    "whether it is goods or services, for a customer in another country",
  NUMBER: "a number of 35 characters at most",
  SELLER_SIREN: "the SIREN of your company",
  SELLER_ADDRESS: "the full address of your company",
  SELLER_VAT_NUMBER: "the VAT number of your company",
  BUYER_SIREN: "the SIREN of the customer",
  BUYER_ADDRESS: "the full address of the customer",
  BUYER_VAT_NUMBER: "the VAT number of the customer",
  PRICE: "a price above zero",
  ELECTRONIC_ADDRESS:
    "an electronic address that starts with the SIREN of its company",
};

/** The statuses of the French reform. */
const statusLabels: Record<number, MessageKey> = {
  200: "Deposited",
  201: "Issued by the platform",
  202: "Received by the platform of the customer",
  203: "Made available to the customer",
  204: "Taken in charge",
  205: "Approved",
  206: "Partly approved",
  207: "Disputed",
  208: "On hold",
  209: "Completed",
  210: "Refused",
  211: "Payment sent",
  212: "Paid by the customer",
  213: "Rejected",
  214: "Approved internally",
  220: "Canceled by its author",
  221: "Routing error",
  501: "Not receivable",
};

export function getStatusLabel(code: number): MessageKey | null {
  return statusLabels[code] ?? null;
}

export type Tone = "neutral" | "good" | "warning" | "bad";

export function getStatusTone(code: number): Tone {
  if ([210, 213, 220, 221, 501].includes(code)) {
    return "bad";
  }

  if ([206, 207, 208].includes(code)) {
    return "warning";
  }

  return [205, 211, 212].includes(code) ? "good" : "neutral";
}

export const flowStatusLabels: Record<FlowStatus, MessageKey> = {
  QUEUED: "Waiting",
  SENT: "Sent, being checked",
  ACCEPTED: "Accepted by the platform",
  FAILED: "Not accepted",
};

/** Whether it takes a credit note, then a new invoice. */
export function isCanceled({ statusCode }: EInvoice): boolean {
  return statusCode !== null && [210, 213, 501].includes(statusCode);
}
