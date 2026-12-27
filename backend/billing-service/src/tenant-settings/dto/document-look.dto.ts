import { Transform } from 'class-transformer';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { OptionalText } from '../../common/validation/optional-text.decorator';
import type { Locale } from '../../email/email-template';

export class UpdateDocumentLookDto {
  /** Like #1d4ed8. Null for black. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() || null : value,
  )
  @IsOptional()
  @Matches(/^#[0-9a-f]{6}$/, { message: 'accentColor must be like #1d4ed8' })
  accentColor?: string | null;

  /** Printed on the invoices, before the late payment terms of the law. */
  @OptionalText(500)
  paymentTermsText?: string | null;

  /** Printed on the invoices and the credit notes, after the legal mentions. */
  @OptionalText(1000)
  documentNote?: string | null;
}

/** With the fields of a form that is not saved yet. */
export class PreviewDocumentDto extends UpdateDocumentLookDto {
  @IsOptional()
  @IsIn(['fr', 'en'])
  locale?: Locale;
}

export class DocumentLookResponseDto {
  accentColor!: string | null;
  paymentTermsText!: string | null;
  documentNote!: string | null;
  /** Its picture is at GET /tenant-settings/document-look/logo. */
  logo!: { sha256: string; width: number; height: number } | null;
}
