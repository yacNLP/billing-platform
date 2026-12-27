import { IsString, MaxLength } from 'class-validator';
import { IsNewPassword } from '../../common/validation/is-password.decorator';

export class ChangePasswordDto {
  @IsString()
  @MaxLength(1000)
  currentPassword!: string;

  @IsNewPassword()
  newPassword!: string;
}
