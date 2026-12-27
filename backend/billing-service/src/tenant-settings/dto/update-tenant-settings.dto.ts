import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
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

  @IsString()
  @MaxLength(100)
  country!: string;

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
}
