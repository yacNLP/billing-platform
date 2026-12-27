import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';
import { IsQuantity } from '../../subscriptions/dto/subscription-price.dto';

export class PreviewChangeDto {
  /** Also the current plan, to take its new price. The agreed one when absent. */
  @IsOptional()
  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  planId?: number;

  /** The current one when absent. */
  @IsOptional()
  @Type((): NumberConstructor => Number)
  @IsQuantity()
  quantity?: number;

  @IsIn(['NOW', 'NEXT_PERIOD'])
  when!: 'NOW' | 'NEXT_PERIOD';
}

export class ConfirmChangeDto extends PreviewChangeDto {
  /** Returned by the preview of the same change. */
  @IsString()
  @IsNotEmpty()
  confirmation!: string;
}
