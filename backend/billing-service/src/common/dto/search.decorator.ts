import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { trim } from '../transformers/transformers';

/** Free text search of a list. */
export function IsSearch() {
  return applyDecorators(
    IsOptional(),
    IsString(),
    MaxLength(200),
    Transform(trim),
  );
}
