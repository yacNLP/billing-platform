export type VatRegime = "STANDARD" | "EXEMPT";
export type OperationCategory = "SERVICES" | "GOODS" | "MIXED";

export type TenantSettings = {
  id: number;
  companyName: string;
  billingEmail: string;
  phone: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  postalCode: string;
  country: string;
  iban: string | null;
  bic: string | null;
  taxId: string | null;
  vatNumber: string | null;
  defaultCurrency: string;
  paymentTerms: number;
  /** Days of delay before the action center asks to decide on a suspension. */
  suspensionDecisionDays: number;
  invoiceFooter: string | null;
  siren: string | null;
  legalForm: string | null;
  shareCapital: string | null;
  registerCity: string | null;
  /** Null until it is chosen: the invoices then do not mention the VAT. */
  vatRegime: VatRegime | null;
  /** In basis points: 2000 is 20%. */
  vatRate: number;
  isVatOnDebits: boolean;
  operationCategory: OperationCategory;
  latePaymentTerms: string | null;
  /** Each new invoice is emailed to its customer. */
  isAutoSendEnabled: boolean;
  /** Days after the due date, or before it when negative. */
  reminderDays: number[];
  /** False when this server sends no email, or runs no job by itself. */
  areEmailsEnabled: boolean;
  areJobsScheduled: boolean;
  /** The customers see their invoices, payments and subscriptions there. */
  isPortalEnabled: boolean;
  portalUrl: string | null;
  /** At the end of the period, from the portal. */
  canCustomersCancel: boolean;
  createdAt: string;
  updatedAt: string;
};

export type UpdateTenantSettingsRequest = {
  companyName: string;
  billingEmail: string;
  phone?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  postalCode: string;
  country: string;
  iban?: string | null;
  bic?: string | null;
  taxId?: string;
  vatNumber?: string;
  defaultCurrency: string;
  paymentTerms: number;
  /** Days of delay before the action center asks to decide on a suspension. */
  suspensionDecisionDays: number;
  invoiceFooter?: string;
  siren: string | null;
  legalForm: string | null;
  shareCapital: string | null;
  registerCity: string | null;
  /** Once chosen, it can be changed but not removed. */
  vatRegime?: VatRegime;
  /** In basis points: 2000 is 20%. */
  vatRate: number;
  isVatOnDebits: boolean;
  operationCategory: OperationCategory;
  latePaymentTerms: string | null;
  isAutoSendEnabled: boolean;
  reminderDays: number[];
  isPortalEnabled: boolean;
  canCustomersCancel: boolean;
};
