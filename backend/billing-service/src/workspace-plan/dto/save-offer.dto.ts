import { BillingInterval } from '@prisma/client';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsCurrency } from '../../common/validation/is-currency.decorator';
import { Trim } from '../../common/validation/transforms';

const MAX_AMOUNT = 100_000_000;
const MAX_LIMIT = 1_000_000;

/** The whole offer: a value left out is erased. */
export class SaveOfferDto {
  @Matches(/^[a-z0-9-]{2,40}$/, {
    message: 'code must have 2 to 40 lowercase letters, digits or hyphens',
  })
  code!: string;

  @IsString()
  @Length(1, 100)
  @Trim()
  name!: string;

  @IsString()
  @MaxLength(500)
  @Trim()
  description!: string;

  @IsString()
  @MaxLength(500)
  @Trim()
  descriptionEn!: string;

  /** In cents, without VAT. Ignored with a Stripe price. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  amount?: number | null;

  @IsCurrency()
  currency!: string;

  @IsIn([BillingInterval.MONTH, BillingInterval.YEAR])
  interval!: BillingInterval;

  @IsOptional()
  @Matches(/^price_\w{1,100}$/, {
    message: 'stripePriceId must be the id of a Stripe price',
  })
  stripePriceId?: string | null;

  @IsInt()
  @Min(1)
  @Max(90)
  trialDays!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_LIMIT)
  maxCustomers?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_LIMIT)
  maxMembers?: number | null;

  @IsBoolean()
  isPublic!: boolean;

  @IsInt()
  @Min(0)
  @Max(1000)
  position!: number;
}
