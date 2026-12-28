import { NumberedDocument } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MAX_DIGITS, MAX_PREFIX_LENGTH, MIN_DIGITS } from '../number-format';

export class PreviewNumberingDto {
  @IsEnum(NumberedDocument)
  kind!: NumberedDocument;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(1, MAX_PREFIX_LENGTH)
  prefix!: string;

  @IsBoolean()
  hasYear!: boolean;

  @IsInt()
  @Min(MIN_DIGITS)
  @Max(MAX_DIGITS)
  digits!: number;

  /** The number of the next document, to follow those of another software. */
  @IsInt()
  @Min(1)
  @Max(999_999_998)
  startNumber!: number;
}

export class UpdateNumberingDto extends PreviewNumberingDto {
  /** Given by the preview. */
  @IsString()
  @MaxLength(64)
  confirmation!: string;

  /** Mandatory once the current series numbered a document. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(300)
  reason?: string;
}
