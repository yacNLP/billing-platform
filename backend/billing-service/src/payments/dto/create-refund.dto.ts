import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
} from 'class-validator';
import { IsPastDate } from '../../common/validation/is-business-date.decorator';
import { Trim } from '../../common/validation/transforms';

export class CreateRefundDto {
  @IsInt()
  @IsPositive()
  @Max(2_147_483_647)
  amount!: number;

  @IsPastDate()
  refundedAt!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string;

  /** The payment given back, when there is one to name. */
  @IsOptional()
  @IsInt()
  @IsPositive()
  paymentId?: number;

  /** What still has to be given back, as a negative amount. 0 when absent. */
  @IsOptional()
  @IsInt()
  @Max(0)
  remainingAfter?: number;
}
