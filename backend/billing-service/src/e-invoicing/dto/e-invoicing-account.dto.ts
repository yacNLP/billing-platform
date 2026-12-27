import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { IsElectronicAddress } from '../../common/validation/legal-identity.decorator';
import { OptionalText } from '../../common/validation/optional-text.decorator';

export class SaveEInvoicingAccountDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  clientId!: string;

  /** Absent to keep the one already saved. It is never sent back. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  clientSecret?: string;

  @OptionalText(100)
  organizationId?: string | null;

  /** The SIREN of the company by default. */
  @IsOptional()
  @IsElectronicAddress()
  electronicAddress?: string | null;

  /** True to send every new document without anybody asking. */
  @IsBoolean()
  isAutomatic!: boolean;
}
