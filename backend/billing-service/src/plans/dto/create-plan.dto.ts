import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  Length,
  Matches,
  MaxLength,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { Transform, TransformFnParams, Type } from 'class-transformer';
import { BillingInterval } from '@prisma/client';
import { trim } from '../../common/transformers/transformers';
import { IsCurrency } from '../../common/validation/is-currency.decorator';

export class CreatePlanDto {
  @IsString()
  @Transform((p: TransformFnParams) => trim(p))
  @Matches(/^[A-Z0-9_-]+$/, {
    message: 'code must be UPPER_SNAKE_CASE like PRO_MONTHLY',
  })
  @Length(3, 64)
  code!: string; // public unique code

  @IsString()
  @Transform((p: TransformFnParams) => trim(p))
  @Length(2, 100)
  name!: string; // display name

  @IsOptional()
  @IsString()
  @Transform((p: TransformFnParams) => trim(p))
  @MaxLength(2000)
  description?: string; // optional description

  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  productId!: number; // FK to Product

  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  @Max(2_147_483_647)
  amount!: number; // minor units (cents)

  @IsCurrency()
  currency!: string;

  @IsEnum(BillingInterval)
  interval!: BillingInterval; // DAY/WEEK/MONTH/YEAR

  @Type((): NumberConstructor => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  intervalCount!: number; // e.g. every 1 month

  @Type((): NumberConstructor => Number)
  @IsInt()
  @Min(0)
  @Max(730)
  trialDays!: number; // 0 means no trial

  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  active?: boolean; // defaults true in DB
}
