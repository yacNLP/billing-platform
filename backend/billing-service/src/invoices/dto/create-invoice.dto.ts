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
  Min,
  ValidateNested,
} from 'class-validator';
import { IsBusinessDate } from '../../common/validation/is-business-date.decorator';
import { IsCurrency } from '../../common/validation/is-currency.decorator';
import { Trim } from '../../common/validation/transforms';

export class InvoiceLineDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description!: string;

  @IsInt()
  @Min(1)
  @Max(1_000_000)
  quantity!: number;

  /** Without VAT, in minor units. */
  @IsInt()
  @IsPositive()
  @Max(2_147_483_647)
  unitAmount!: number;

  /** Taken off the whole line, without VAT, in minor units. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  discountAmount?: number;

  /** In basis points: 2000 is 20%. The usual rate of the company when absent. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5000)
  vatRate?: number;
}

export class CreateInvoiceDto {
  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  subscriptionId!: number;

  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  customerId!: number;

  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  @Max(2_147_483_647)
  @IsOptional()
  amountDue?: number;

  /** Instead of amountDue. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines?: InvoiceLineDto[];

  @IsOptional()
  @IsCurrency()
  currency?: string;

  @IsBusinessDate()
  periodStart!: string;

  @IsBusinessDate()
  periodEnd!: string;

  @IsOptional()
  @IsBusinessDate()
  issuedAt?: string;

  @IsBusinessDate()
  dueAt!: string;
}
