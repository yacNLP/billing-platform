import { applyDecorators, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  resolveThrottleLimit,
  resolveThrottleTtlMilliseconds,
  ThrottleName,
} from './auth-throttle.config';

/** Limits the requests of one address to a public route. */
export function AuthThrottle(name: ThrottleName) {
  return applyDecorators(
    UseGuards(ThrottlerGuard),
    Throttle({
      default: {
        limit: () => resolveThrottleLimit(name),
        ttl: () => resolveThrottleTtlMilliseconds(name),
      },
    }),
  );
}
