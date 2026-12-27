import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { ArrayMinSize, IsEnum, IsOptional } from 'class-validator';

/** Accepts one value, or several separated by commas: status=ISSUED,OVERDUE */
export function IsOneOrMoreOf(values: Record<string, string>) {
  return applyDecorators(
    IsOptional(),
    ArrayMinSize(1),
    IsEnum(values, { each: true }),
    Transform(({ value }): unknown =>
      typeof value === 'string' ? value.split(',') : value,
    ),
  );
}
