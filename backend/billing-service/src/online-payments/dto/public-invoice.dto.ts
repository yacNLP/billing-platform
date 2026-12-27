import { InvoiceStatus } from '@prisma/client';
import { IsBoolean, IsString, Matches } from 'class-validator';

/** In the body, because the addresses are written in the logs. */
export class InvoiceTokenDto {
  @IsString()
  @Matches(/^[\w-]{43}$/)
  token!: string;
}

export class StartCheckoutDto extends InvoiceTokenDto {
  /** The customer agrees that their next invoices are charged automatically. */
  @IsBoolean()
  savesMethod!: boolean;
}

/** Nothing else about the company, nor about the customer. */
export class PublicInvoiceDto {
  companyName!: string;
  companyEmail!: string | null;
  customerName!: string;
  locale!: 'fr' | 'en';
  invoiceNumber!: string;
  status!: InvoiceStatus;
  currency!: string;
  amountDue!: number;
  amountPaid!: number;
  amountCredited!: number;
  remainingAmount!: number;
  issuedAt!: Date;
  dueAt!: Date;
  isPaymentProcessing!: boolean;
  canPay!: boolean;
  isTestMode!: boolean;
  /** Where the customer sees all their invoices, when the company allows it. */
  portalUrl!: string | null;
  autoPay!: { isEnabled: boolean; method: string | null };
}
