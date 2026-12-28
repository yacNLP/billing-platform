import { IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { IsCurrency } from '../../common/validation/is-currency.decorator';
import { Trim } from '../../common/validation/transforms';
import { IsCurrentTerms } from '../../terms/terms';

export class CreateWorkspaceDto {
  @IsString()
  @Length(2, 200)
  @Trim()
  companyName!: string;

  /** The version of the terms of service that was read and accepted. */
  @IsCurrentTerms()
  acceptedTerms!: string;

  @IsOptional()
  @IsCurrency()
  defaultCurrency?: string;

  /** The offer to try, by its code. An unknown one is replaced by the first. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  offer?: string;
}
