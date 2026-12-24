import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';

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
  @IsDateString()
  startDate?: string;

  /** Of the replacement preview, when the customer has a late or suspended one. */
  @IsOptional()
  @IsString()
  replacementConfirmation?: string;

  @IsOptional()
  @IsBoolean()
  cancelAtPeriodEnd?: boolean;
}
