import { Type } from 'class-transformer';
import { IsInt, IsPositive } from 'class-validator';

export class ReplacementQueryDto {
  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  customerId!: number;

  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  productId!: number;
}
