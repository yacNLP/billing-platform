import { applyDecorators } from '@nestjs/common';
import { IsString, MinLength, ValidateBy } from 'class-validator';

// bcrypt ignores what follows, so a longer password would not be what it seems.
const MAX_BYTES = 72;

export function IsNewPassword() {
  return applyDecorators(IsString(), MinLength(8), hasAtMostBytes(MAX_BYTES));
}

function hasAtMostBytes(max: number): PropertyDecorator {
  return ValidateBy(
    {
      name: 'hasAtMostBytes',
      validator: {
        validate: (value: unknown): boolean =>
          typeof value === 'string' && Buffer.byteLength(value) <= max,
      },
    },
    { message: `$property must be ${max} bytes at most` },
  );
}
