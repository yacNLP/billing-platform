import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';
import { IsCurrency } from '../../common/validation/is-currency.decorator';
import { IsNewPassword } from '../../common/validation/is-password.decorator';
import { NormalizeEmail, Trim } from '../../common/validation/transforms';
import { IsCurrentTerms } from '../../terms/terms';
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

  /** The version of the terms of service that was read and accepted. */
  @IsCurrentTerms()
  acceptedTerms!: string;

  @IsOptional()
  @IsEmail()
  @NormalizeEmail()
  billingEmail?: string;

  @IsOptional()
  @IsCurrency()
  defaultCurrency?: string;

  /** The offer to try, by its code. An unknown one is replaced by the first. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  offer?: string;

  @IsOptional()
  @IsIn(LOCALES)
  locale?: Locale;
}
