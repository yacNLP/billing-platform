import { IsString, Length, MaxLength } from 'class-validator';

export class CodeDto {
  /** Of the application, or a recovery code. */
  @IsString()
  @Length(6, 40)
  code!: string;
}

export class SecondFactorDto extends CodeDto {
  /** Given by the first step of the sign in. */
  @IsString()
  @MaxLength(1000)
  secondFactorToken!: string;
}
