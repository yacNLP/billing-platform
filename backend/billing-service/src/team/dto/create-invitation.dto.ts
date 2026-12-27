import { Role } from '@prisma/client';
import { IsEmail, IsEnum } from 'class-validator';
import { NormalizeEmail } from '../../common/validation/transforms';

export class CreateInvitationDto {
  @IsEmail()
  @NormalizeEmail()
  email!: string;

  @IsEnum(Role)
  role!: Role;
}
