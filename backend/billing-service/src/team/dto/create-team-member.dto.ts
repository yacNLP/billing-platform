import { IsEmail, IsEnum } from 'class-validator';
import { Role } from '@prisma/client';
import { IsNewPassword } from '../../common/validation/is-password.decorator';
import { NormalizeEmail } from '../../common/validation/transforms';

export class CreateTeamMemberDto {
  @IsEmail()
  @NormalizeEmail()
  email!: string;

  @IsNewPassword()
  password!: string;

  @IsEnum(Role)
  role!: Role;
}
