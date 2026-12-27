import { OperationCategory, VatRegime } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  IsBic,
  IsIban,
  IsSiren,
  toCountryCode,
} from '../../common/validation/legal-identity.decorator';
import {
  NotNull,
  OptionalText,
} from '../../common/validation/optional-text.decorator';
import { IsCurrency } from '../../common/validation/is-currency.decorator';

export class UpdateTenantSettingsDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  companyName!: string;

  @IsOptional()
  @IsUrl({ require_protocol: true })
  @MaxLength(2000)
  logoUrl?: string;

  @IsEmail()
  billingEmail!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @IsString()
  @MaxLength(200)
  addressLine1!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  addressLine2?: string;

  @IsString()
  @MaxLength(100)
  city!: string;

  @IsString()
  @MaxLength(20)
  postalCode!: string;

  /** A code such as FR, or a name. Empty until the company fills it in. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (toCountryCode(value) ?? value.trim()) : value,
  )
  @Matches(/^([A-Z]{2})?$/, { message: 'country must be a known country' })
  country!: string;

  /** Where the customers send their transfers. Printed on the invoices. */
  @IsOptional()
  @IsIban()
  iban?: string | null;

  @IsOptional()
  @IsBic()
  bic?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  taxId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  vatNumber?: string;

  @IsCurrency()
  defaultCurrency!: string;

  @IsInt()
  @Min(0)
  @Max(120)
  paymentTerms!: number;

  /** Unchanged when absent. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  suspensionDecisionDays?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  invoiceFooter?: string;

  @IsOptional()
  @IsSiren()
  siren?: string | null;

  @OptionalText(100)
  legalForm?: string | null;

  @OptionalText(50)
  shareCapital?: string | null;

  @OptionalText(100)
  registerCity?: string | null;

  /** Unchanged when absent. Once chosen, it cannot be removed. */
  @NotNull()
  @IsEnum(VatRegime)
  vatRegime?: VatRegime;

  /** In basis points: 2000 is 20%. */
  @NotNull()
  @IsInt()
  @Min(1)
  @Max(5000)
  vatRate?: number;

  @NotNull()
  @IsBoolean()
  isVatOnDebits?: boolean;

  @NotNull()
  @IsEnum(OperationCategory)
  operationCategory?: OperationCategory;

  /** Replaces the usual text on late payments. */
  @OptionalText(1000)
  latePaymentTerms?: string | null;

  /** Emails each new invoice to its customer. Unchanged when absent. */
  @NotNull()
  @IsBoolean()
  isAutoSendEnabled?: boolean;

  /** Days after the due date, or before it when negative. Empty for none. */
  @NotNull()
  @IsArray()
  @ArrayMaxSize(6)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(-30, { each: true })
  @Max(180, { each: true })
  reminderDays?: number[];

  /** Opens the portal of the customers. Unchanged when absent. */
  @NotNull()
  @IsBoolean()
  isPortalEnabled?: boolean;

  /** Lets them end a subscription there, at the end of its period. */
  @NotNull()
  @IsBoolean()
  canCustomersCancel?: boolean;
}
