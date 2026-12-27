import { IsEmail, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../common/validation/transforms';

export class ChangeEmailDto {
  @IsEmail()
  @NormalizeEmail()
  email!: string;

  @IsString()
  @MaxLength(1000)
  currentPassword!: string;
}
