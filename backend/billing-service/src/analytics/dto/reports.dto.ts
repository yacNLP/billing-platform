import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO4217CurrencyCode,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';

const MONTH = /^20\d\d-(0[1-9]|1[0-2])$/;

export class CurrencyQueryDto {
  /** The one of the company by default: amounts are never converted. */
  @IsOptional()
  @IsISO4217CurrencyCode()
  currency?: string;
}

/** Whole months, both included. The last twelve by default. */
export class PeriodQueryDto extends CurrencyQueryDto {
  @IsOptional()
  @Matches(MONTH, { message: 'from must be a month such as 2027-01' })
  from?: string;

  @IsOptional()
  @Matches(MONTH, { message: 'to must be a month such as 2027-01' })
  to?: string;
}

export class AgingQueryDto extends CurrencyQueryDto {
  @IsOptional()
  @Type((): NumberConstructor => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type((): NumberConstructor => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number = 20;
}
