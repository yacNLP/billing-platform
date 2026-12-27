import { Transform } from 'class-transformer';
import { IsEmail, IsEnum } from 'class-validator';
import { Role } from '@prisma/client';
import { IsNewPassword } from '../../common/validation/is-password.decorator';

function normalizeEmail(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export class CreateTeamMemberDto {
  @IsEmail()
  @Transform(({ value }) => normalizeEmail(value))
  email!: string;

  @IsNewPassword()
  password!: string;

  @IsEnum(Role)
  role!: Role;
}
