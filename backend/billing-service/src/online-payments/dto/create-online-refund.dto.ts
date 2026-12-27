import { OmitType } from '@nestjs/swagger';
import { IsInt, IsPositive } from 'class-validator';
import { CreateRefundDto } from '../../payments/dto/create-refund.dto';

/** The date and the reference are those of Stripe. */
export class CreateOnlineRefundDto extends OmitType(CreateRefundDto, [
  'paymentId',
  'reference',
  'refundedAt',
]) {
  @IsInt()
  @IsPositive()
  paymentId!: number;
}
