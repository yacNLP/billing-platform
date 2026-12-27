import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsPositive, Max } from 'class-validator';
import { IsBusinessDate } from '../../common/validation/is-business-date.decorator';
import { IsCurrency } from '../../common/validation/is-currency.decorator';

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
  amountDue!: number;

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
