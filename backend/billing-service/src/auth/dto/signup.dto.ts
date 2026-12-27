import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length } from 'class-validator';
import { IsCurrency } from '../../common/validation/is-currency.decorator';
import { IsNewPassword } from '../../common/validation/is-password.decorator';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function normalizeEmail(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export class SignupDto {
  @IsString()
  @Length(2, 200)
  @Transform(({ value }) => trimString(value))
  companyName!: string;

  @IsEmail()
  @Transform(({ value }) => normalizeEmail(value))
  email!: string;

  @IsNewPassword()
  password!: string;

  @IsOptional()
  @IsEmail()
  @Transform(({ value }) => normalizeEmail(value))
  billingEmail?: string;

  @IsOptional()
  @IsCurrency()
  defaultCurrency?: string;
}
