import { SubscriptionStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { IsOneOrMoreOf } from '../../common/dto/one-or-more.decorator';
import { IsSearch } from '../../common/dto/search.decorator';

export class SubscriptionsQueryDto {
  @IsOneOrMoreOf(SubscriptionStatus)
  status?: SubscriptionStatus[];

  /** Customer name or email, plan name or code, or id of the subscription. */
  @IsSearch()
  search?: string;

  @IsOptional()
  @Type((): NumberConstructor => Number)
  @IsInt()
  @Min(1)
  customerId?: number;

  @IsOptional()
  @Type((): NumberConstructor => Number)
  @IsInt()
  @Min(1)
  planId?: number;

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
