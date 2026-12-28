import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { IsBusinessDate } from '../../common/validation/is-business-date.decorator';
import { Trim } from '../../common/validation/transforms';
import { InvoiceLineDto } from './create-invoice.dto';

/** A one-off invoice, before it is issued. Only the days of the dates count. */
export class InvoiceDraftDto {
  @IsInt()
  @IsPositive()
  customerId!: number;

  /** None as long as it is not issued. */
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines!: InvoiceLineDto[];

  @IsBusinessDate()
  serviceStart!: string;

  /** The last day. The same as the first one when absent. */
  @IsOptional()
  @IsBusinessDate()
  serviceEnd?: string;

  /** The day of the issue when absent. */
  @IsOptional()
  @IsBusinessDate()
  issuedOn?: string | null;

  @IsBusinessDate()
  dueOn!: string;

  /** Printed on the invoice: payment terms, number of an order... */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  terms?: string | null;
}

export class DraftVersionDto {
  /** As read: refused when somebody changed the draft in the meantime. */
  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  version!: number;
}

export class UpdateInvoiceDraftDto extends InvoiceDraftDto {
  @IsInt()
  @IsPositive()
  version!: number;
}
