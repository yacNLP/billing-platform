import { IsString, MaxLength } from 'class-validator';
import { IsNewPassword } from '../../common/validation/is-password.decorator';

export class ResetPasswordDto {
  @IsString()
  @MaxLength(200)
  token!: string;

  @IsNewPassword()
  password!: string;
}
