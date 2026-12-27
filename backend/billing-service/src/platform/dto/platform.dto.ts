import { WorkspacePlanStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { IsSearch } from '../../common/dto/search.decorator';
import { Trim } from '../../common/validation/transforms';

export class PlatformPageDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page: number = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  pageSize: number = 20;
}

export class WorkspacesQueryDto extends PlatformPageDto {
  @IsSearch()
  search?: string;

  @IsOptional()
  @IsIn([...Object.values(WorkspacePlanStatus), 'CLOSED'])
  status?: WorkspacePlanStatus | 'CLOSED';
}

export class ReasonDto {
  /** Kept in the journal, for the company and for the staff. */
  @IsString()
  @Length(3, 500)
  @Trim()
  reason!: string;
}

export class SetWorkspacePlanDto extends ReasonDto {
  @IsIn([WorkspacePlanStatus.PILOT, WorkspacePlanStatus.TRIALING])
  status!: 'PILOT' | 'TRIALING';

  /** Its limits apply. None: no limit. */
  @IsOptional()
  @IsInt()
  @Min(1)
  offerId?: number | null;

  /** For a trial. */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  trialEndsAt?: Date;
}
