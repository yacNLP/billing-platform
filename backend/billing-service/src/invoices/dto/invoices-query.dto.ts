import { InvoiceStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsPositive, Max, Min } from 'class-validator';
import { IsOneOrMoreOf } from '../../common/dto/one-or-more.decorator';
import { IsSearch } from '../../common/dto/search.decorator';

export class InvoicesQueryDto {
  @IsOneOrMoreOf(InvoiceStatus)
  status?: InvoiceStatus[];

  /** Invoice number, customer name or email. */
  @IsSearch()
  search?: string;

  @IsOptional()
  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  customerId?: number;

  @IsOptional()
  @Type((): NumberConstructor => Number)
  @IsInt()
  @IsPositive()
  subscriptionId?: number;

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
