import type { OperationCategory, VatRegime } from '@prisma/client';

export class TenantSettingsResponseDto {
  id!: number;
  companyName!: string;
  logoUrl!: string | null;
  billingEmail!: string;
  phone!: string | null;
  addressLine1!: string;
  addressLine2!: string | null;
  city!: string;
  postalCode!: string;
  country!: string;
  taxId!: string | null;
  vatNumber!: string | null;
  siren!: string | null;
  legalForm!: string | null;
  shareCapital!: string | null;
  registerCity!: string | null;
  vatRegime!: VatRegime | null;
  vatRate!: number;
  isVatOnDebits!: boolean;
  operationCategory!: OperationCategory;
  latePaymentTerms!: string | null;
  defaultCurrency!: string;
  paymentTerms!: number;
  suspensionDecisionDays!: number;
  invoiceFooter!: string | null;
  isAutoSendEnabled!: boolean;
  reminderDays!: number[];
  /** Whether this installation can send emails, and runs the jobs by itself. */
  areEmailsEnabled!: boolean;
  areJobsScheduled!: boolean;
  createdAt!: Date;
  updatedAt!: Date;
}
