import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class ServiceChangeQueryDto {
  /** When the service was really suspended or resumed. */
  @IsDateString({ strict: true })
  effectiveAt!: string;
}

export class ConfirmServiceChangeDto extends ServiceChangeQueryDto {
  /** Returned by the preview for the same date. */
  @IsString()
  @IsNotEmpty()
  confirmation!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
