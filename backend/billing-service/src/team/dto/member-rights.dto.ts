import { Role } from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsOptional,
} from 'class-validator';
import { GRANTABLE_PERMISSIONS } from '../../auth/permissions';
import type { Permission } from '../../auth/permissions';

export class MemberRightsDto {
  @IsEnum(Role)
  role!: Role;

  /** Added to those of the role. Without it, only those of the role. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(GRANTABLE_PERMISSIONS.length)
  @IsIn(GRANTABLE_PERMISSIONS, { each: true })
  extraPermissions?: Permission[];
}
