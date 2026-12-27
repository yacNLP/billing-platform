import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { JobRunStatus } from '@prisma/client';
import { BILLING_JOBS, type BillingJob } from '../jobs';

export class JobRunsQueryDto {
  @IsOptional()
  @IsIn(BILLING_JOBS)
  job?: BillingJob;

  @IsOptional()
  @IsEnum(JobRunStatus)
  status?: JobRunStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}
