import { IsEmail } from 'class-validator';
import { NormalizeEmail } from '../../common/validation/transforms';

export class ForgotPasswordDto {
  @IsEmail()
  @NormalizeEmail()
  email!: string;
}
