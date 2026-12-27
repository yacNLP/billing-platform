import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  ValidateNested,
} from 'class-validator';
import { IsBusinessDate } from '../../common/validation/is-business-date.decorator';
import { DiscountDto, IsQuantity } from './subscription-price.dto';

export class CreateSubscriptionDto {
  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  customerId!: number;

  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  planId!: number;

  /** 1 when absent. */
  @IsOptional()
  @IsQuantity()
  quantity?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => DiscountDto)
  discount?: DiscountDto;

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
