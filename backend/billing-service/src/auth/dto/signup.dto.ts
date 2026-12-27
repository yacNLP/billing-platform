import { IsEmail, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { IsCurrency } from '../../common/validation/is-currency.decorator';
import { IsNewPassword } from '../../common/validation/is-password.decorator';
import { NormalizeEmail, Trim } from '../../common/validation/transforms';
import { LOCALES } from '../../email/email-template';
import type { Locale } from '../../email/email-template';

export class SignupDto {
  @IsString()
  @Length(2, 200)
  @Trim()
  companyName!: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  @Trim()
  name?: string;

  @IsEmail()
  @NormalizeEmail()
  email!: string;

  @IsNewPassword()
  password!: string;

  @IsOptional()
  @IsEmail()
  @NormalizeEmail()
  billingEmail?: string;

  @IsOptional()
  @IsCurrency()
  defaultCurrency?: string;

  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;
}
