import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { type Locale, LOCALES } from '../../email/email-template';
import {
  MAX_SUBJECT_LENGTH,
  MAX_TEXT_LENGTH,
  WORDING_KINDS,
  type WordingKind,
} from '../email-wordings';

export class EmailWordingParamsDto {
  @IsIn(WORDING_KINDS)
  kind!: WordingKind;

  @IsIn(LOCALES)
  locale!: Locale;
}

/** Plain text only, with variables such as {{customerName}}. */
export class EmailWordingDto {
  /** Not for the signature. */
  @IsOptional()
  @IsString()
  @MaxLength(MAX_SUBJECT_LENGTH)
  subject?: string | null;

  @IsString()
  @MaxLength(MAX_TEXT_LENGTH)
  text!: string;
}
