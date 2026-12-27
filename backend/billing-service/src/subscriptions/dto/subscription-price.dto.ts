import { applyDecorators } from '@nestjs/common';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export function IsQuantity() {
  return applyDecorators(IsInt(), Min(1), Max(1_000_000));
}

/** Either a rate or an amount, taken off the next periods. */
export class DiscountDto {
  /** In basis points: 1000 is 10%. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(9999)
  rate?: number;

  /** For each period, without VAT, in minor units. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  amount?: number;

  /** How many periods it lasts. Until it is ended when absent. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(120)
  periods?: number;
}
