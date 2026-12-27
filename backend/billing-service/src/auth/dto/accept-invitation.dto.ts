import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsNewPassword } from '../../common/validation/is-password.decorator';
import { Trim } from '../../common/validation/transforms';
import { LOCALES } from '../../email/email-template';
import type { Locale } from '../../email/email-template';
import { TokenDto } from './token.dto';

export class AcceptInvitationDto extends TokenDto {
  @IsString()
  @Length(1, 100)
  @Trim()
  name!: string;

  @IsNewPassword()
  password!: string;

  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;
}
