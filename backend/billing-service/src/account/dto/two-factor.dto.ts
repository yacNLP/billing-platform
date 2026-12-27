import { IsString, MaxLength } from 'class-validator';
import { CodeDto } from '../../auth/dto/second-factor.dto';

export class CurrentPasswordDto {
  @IsString()
  @MaxLength(1000)
  currentPassword!: string;
}

export class PasswordAndCodeDto extends CodeDto {
  @IsString()
  @MaxLength(1000)
  currentPassword!: string;
}
