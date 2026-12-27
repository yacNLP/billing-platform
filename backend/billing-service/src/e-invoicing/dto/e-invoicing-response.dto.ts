import type { EInvoiceFlowKind, EInvoiceFlowStatus } from '@prisma/client';
import type { Reason } from '../lifecycle';
import type { MissingItem } from '../readiness';

export type EInvoicingAccountResponse = {
  clientId: string;
  organizationId: string | null;
  electronicAddress: string | null;
  isAutomatic: boolean;
  /** The documents issued before it are sent by hand. */
  sendsFrom: Date;
  lastSyncAt: Date | null;
};

export type EInvoicingResponse = {
  /** Null when RevenueOps is not connected to any approved platform. */
  platform: { name: string; isLive: boolean } | null;
  account: EInvoicingAccountResponse | null;
  /** What the settings of the company lack to issue electronic invoices. */
  missing: MissingItem[];
  customersToComplete: number;
};

export type EInvoiceResponse = {
  /** What prevents the document from being sent, for good. */
  missing: MissingItem[];
  canSend: boolean;
  /** Null until the platform says something. */
  statusCode: number | null;
  statusAt: Date | null;
  /** The last sending of the document. */
  sending: {
    status: EInvoiceFlowStatus;
    sentAt: Date | null;
    error: string | null;
    nextAttemptAt: Date | null;
  } | null;
  events: { id: number; code: number; reasons: Reason[]; occurredAt: Date }[];
  /** The payments told to the platform, for the VAT. */
  payments: {
    id: number;
    kind: EInvoiceFlowKind;
    status: EInvoiceFlowStatus;
    createdAt: Date;
    error: string | null;
  }[];
};
