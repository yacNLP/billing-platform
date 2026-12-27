import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../../common/validation/transforms';

export class CreditedLineDto {
  @IsInt()
  @IsPositive()
  invoiceLineId!: number;

  /** Without VAT, in minor units. */
  @IsInt()
  @IsPositive()
  @Max(2_147_483_647)
  amount!: number;
}

export class PreviewCreditNoteDto {
  /** Everything that is not credited yet when there is neither this nor amount. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreditedLineDto)
  lines?: CreditedLineDto[];

  /** Only for an invoice older than the lines. */
  @IsOptional()
  @IsInt()
  @IsPositive()
  @Max(2_147_483_647)
  amount?: number;
}

export class CreateCreditNoteDto extends PreviewCreditNoteDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  /**
   * What the customer owes after the credit note, negative when money must be
   * given back. Required for a partial one.
   */
  @IsOptional()
  @IsInt()
  remainingAfter?: number;
}
