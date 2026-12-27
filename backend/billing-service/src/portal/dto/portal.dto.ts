import type {
  BillingInterval,
  InvoiceStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import {
  NotNull,
  OptionalText,
} from '../../common/validation/optional-text.decorator';

export class RequestLinkDto {
  @IsString()
  @MaxLength(32)
  company!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsEmail()
  @MaxLength(190)
  email!: string;
}

/** In the body, because the addresses are written in the logs. */
export class OpenPortalDto {
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  token!: string;
}

/** Not the legal identity, nor the email: the company checks them. */
export class UpdatePortalProfileDto {
  @OptionalText(200)
  addressLine1?: string | null;

  @OptionalText(200)
  addressLine2?: string | null;

  @OptionalText(20)
  postalCode?: string | null;

  @OptionalText(100)
  city?: string | null;

  @NotNull()
  @IsIn(['fr', 'en'])
  locale?: string;
}

export class PortalPageQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page?: number = 1;
}

export class PortalCheckoutDto {
  /** The customer agrees that their next invoices are charged automatically. */
  @IsBoolean()
  savesMethod!: boolean;
}

export class PortalOverviewDto {
  company!: {
    key: string;
    name: string;
    email: string;
    phone: string | null;
  };
  customer!: {
    name: string;
    email: string;
    siren: string | null;
    vatNumber: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    postalCode: string | null;
    city: string | null;
    country: string | null;
    locale: 'fr' | 'en';
  };
  canCancelSubscriptions!: boolean;
  /** What remains due, by currency: amounts in several are never added up. */
  balances!: {
    currency: string;
    amount: number;
    overdueAmount: number;
    invoices: number;
  }[];
  payment!: {
    isAvailable: boolean;
    isTestMode: boolean;
    autoPay: { isEnabled: boolean; method: string | null; since: Date | null };
  };
}

export class PortalPriceDto {
  /** For one period, without VAT. */
  amount!: number;
  discountAmount!: number;
}

export class PortalSubscriptionDto {
  id!: number;
  productName!: string;
  planName!: string;
  status!: SubscriptionStatus;
  isUpcoming!: boolean;
  quantity!: number;
  currency!: string;
  interval!: BillingInterval;
  intervalCount!: number;
  price!: PortalPriceDto;
  /** Null when it does not renew. */
  nextPrice!: PortalPriceDto | null;
  startDate!: Date;
  currentPeriodStart!: Date;
  currentPeriodEnd!: Date;
  trialEnd!: Date | null;
  endedAt!: Date | null;
  cancelAtPeriodEnd!: boolean;
  canCancel!: boolean;
  canUndoCancellation!: boolean;
}

export class PortalInvoiceDto {
  id!: number;
  invoiceNumber!: string;
  status!: InvoiceStatus;
  currency!: string;
  amountDue!: number;
  remainingAmount!: number;
  issuedAt!: Date;
  dueAt!: Date;
}

export class PortalInvoiceDetailsDto extends PortalInvoiceDto {
  amountExclTax!: number | null;
  amountTax!: number | null;
  amountPaid!: number;
  amountCredited!: number;
  canPay!: boolean;
  isPaymentProcessing!: boolean;
  isTestMode!: boolean;
  /** Where to send a transfer, as printed on the invoice. */
  bankAccount!: { iban: string; bic: string | null } | null;
  lines!: {
    description: string;
    quantity: number;
    unitAmount: number;
    discountAmount: number;
    amount: number;
    vatRate: number | null;
  }[];
  creditNotes!: {
    id: number;
    creditNoteNumber: string;
    amount: number;
    issuedAt: Date;
  }[];
}

export class PortalMovementDto {
  /** Unique in the list: payments and refunds have their own numbers. */
  key!: string;
  kind!: 'PAYMENT' | 'REFUND';
  status!: 'SUCCESS' | 'PENDING' | 'FAILED' | 'CANCELED';
  date!: Date;
  amount!: number;
  currency!: string;
  invoiceId!: number;
  invoiceNumber!: string;
}

export const PORTAL_PAGE_SIZE = 20;
