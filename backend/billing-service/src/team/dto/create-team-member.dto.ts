import { IsEmail } from 'class-validator';
import { IsNewPassword } from '../../common/validation/is-password.decorator';
import { NormalizeEmail } from '../../common/validation/transforms';
import { MemberRightsDto } from './member-rights.dto';

export class CreateTeamMemberDto extends MemberRightsDto {
  @IsEmail()
  @NormalizeEmail()
  email!: string;

  @IsNewPassword()
  password!: string;
}
