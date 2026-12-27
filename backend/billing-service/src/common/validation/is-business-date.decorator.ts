import { applyDecorators } from '@nestjs/common';
import { IsDateString, ValidateBy, ValidationOptions } from 'class-validator';

const EARLIEST = Date.UTC(2000, 0, 1);
const LATEST = Date.UTC(2100, 0, 1);
/** The day has already changed there when it has not in UTC. */
const FURTHEST_TIME_ZONE_MS = 14 * 60 * 60 * 1000;

/** A date and time, in a range that rejects typing errors like the year 0202. */
export function IsBusinessDate() {
  return applyDecorators(
    IsDateString(),
    isDateBetween(
      () => EARLIEST,
      () => LATEST,
      { message: '$property must be between the years 2000 and 2100' },
    ),
  );
}

/** For what already happened. Today is accepted in every time zone. */
export function IsPastDate() {
  return applyDecorators(
    IsDateString(),
    isDateBetween(
      () => EARLIEST,
      () => Date.now() + FURTHEST_TIME_ZONE_MS,
      {
        message: '$property cannot be in the future, nor before the year 2000',
      },
    ),
  );
}

function isDateBetween(
  min: () => number,
  max: () => number,
  options: ValidationOptions,
): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isDateBetween',
      validator: {
        validate(value: unknown): boolean {
          const time = typeof value === 'string' ? Date.parse(value) : NaN;
          return time >= min() && time <= max();
        },
      },
    },
    options,
  );
}
