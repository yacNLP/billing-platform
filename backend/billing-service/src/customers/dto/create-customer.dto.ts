import { VatTreatment } from '@prisma/client';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  IsCountryCode,
  IsElectronicAddress,
  IsSiren,
  IsVatNumber,
} from '../../common/validation/legal-identity.decorator';
import {
  NotNull,
  OptionalText,
} from '../../common/validation/optional-text.decorator';

export class CreateCustomerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsEmail()
  @MaxLength(190)
  email!: string;

  @IsOptional()
  @IsSiren()
  siren?: string | null;

  @IsOptional()
  @IsVatNumber()
  vatNumber?: string | null;

  @OptionalText(200)
  addressLine1?: string | null;

  @OptionalText(200)
  addressLine2?: string | null;

  @OptionalText(20)
  postalCode?: string | null;

  @OptionalText(100)
  city?: string | null;

  @IsOptional()
  @IsCountryCode()
  country?: string | null;

  @NotNull()
  @IsEnum(VatTreatment)
  vatTreatment?: VatTreatment;

  /** Where the platforms deliver its electronic invoices. Its SIREN by default. */
  @IsOptional()
  @IsElectronicAddress()
  electronicAddress?: string | null;

  /** Of the documents and emails that the customer receives. */
  @NotNull()
  @IsIn(['fr', 'en'])
  locale?: string;

  /** False to never send an automatic reminder to this customer. */
  @NotNull()
  @IsBoolean()
  areRemindersEnabled?: boolean;
}
