import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';
import { IsBusinessDate } from '../../common/validation/is-business-date.decorator';

export class CreateSubscriptionDto {
  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  customerId!: number;

  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  planId!: number;

  @IsOptional()
  @IsBusinessDate()
  startDate?: string;

  /** Of the replacement preview, when the customer has a late or suspended one. */
  @IsOptional()
  @IsString()
  replacementConfirmation?: string;

  @IsOptional()
  @IsBoolean()
  cancelAtPeriodEnd?: boolean;
}
