import { PaymentStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsDefined,
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  ValidateIf,
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';
import { IsPastDate } from '../../common/validation/is-business-date.decorator';
import { IsCurrency } from '../../common/validation/is-currency.decorator';

function IsAbsentUnlessStatus(
  status: PaymentStatus,
  validationOptions?: ValidationOptions,
) {
  return (object: object, propertyName: string): void => {
    registerDecorator({
      name: 'isAbsentUnlessStatus',
      target: object.constructor,
      propertyName,
      constraints: [status],
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          const expectedStatus = args.constraints[0] as PaymentStatus;
          const dto = args.object as CreatePaymentDto;

          if (dto.status === expectedStatus) {
            return true;
          }

          return value === undefined || value === null || value === '';
        },
      },
    });
  };
}

export class CreatePaymentDto {
  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  invoiceId!: number;

  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  amount!: number;

  @IsCurrency()
  currency!: string;

  @IsEnum(PaymentStatus)
  status!: PaymentStatus;

  @IsAbsentUnlessStatus(PaymentStatus.SUCCESS, {
    message: 'paidAt must be absent unless status is SUCCESS',
  })
  @ValidateIf(
    (o: CreatePaymentDto): boolean => o.status === PaymentStatus.SUCCESS,
  )
  @IsDefined()
  @IsPastDate()
  paidAt?: string;

  @IsAbsentUnlessStatus(PaymentStatus.FAILED, {
    message: 'failureReason must be absent unless status is FAILED',
  })
  @ValidateIf(
    (o: CreatePaymentDto): boolean => o.status === PaymentStatus.FAILED,
  )
  @IsDefined()
  @IsString()
  @MaxLength(1000)
  failureReason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  provider?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  providerReference?: string;

  /**
   * What the customer owes after this payment: more than 0 for a partial one,
   * less for an overpayment. 0 when absent.
   */
  @IsOptional()
  @IsInt()
  remainingAfter?: number;
}
