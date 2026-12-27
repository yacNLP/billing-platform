import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

/** Trimmed. An empty text, like null, means that there is none. */
export function OptionalText(maxLength: number) {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() || null : value,
    ),
    IsOptional(),
    IsString(),
    MaxLength(maxLength),
  );
}

/** For a column that has a default: may be absent, but not null. */
export function NotNull() {
  return ValidateIf((_, value) => value !== undefined);
}
