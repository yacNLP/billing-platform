import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { Trim } from '../../common/validation/transforms';
import { LOCALES } from '../../email/email-template';
import type { Locale } from '../../email/email-template';

export class UpdateAccountDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  @Trim()
  name?: string;

  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;
}
