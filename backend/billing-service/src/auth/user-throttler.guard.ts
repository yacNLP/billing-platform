import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';
import {
  resolveThrottleLimit,
  resolveThrottleTtlMilliseconds,
} from './auth-throttle.config';
import type { AuthenticatedRequest } from './types/authenticated-request.type';

/** Limits a signed in user on the whole API. The public routes have their own. */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected shouldSkip(context: ExecutionContext): Promise<boolean> {
    const { user } = context
      .switchToHttp()
      .getRequest<Partial<AuthenticatedRequest>>();

    return Promise.resolve(!user);
  }

  /** Without the lower limit that some routes add. */
  protected handleRequest(request: ThrottlerRequest): Promise<boolean> {
    const ttl = resolveThrottleTtlMilliseconds('USER');

    return super.handleRequest({
      ...request,
      limit: resolveThrottleLimit('USER'),
      ttl,
      blockDuration: ttl,
    });
  }

  protected getTracker(req: AuthenticatedRequest): Promise<string> {
    return Promise.resolve(`user:${req.user.id}`);
  }

  /** One counter for all the routes. */
  protected generateKey(_context: ExecutionContext, tracker: string): string {
    return tracker;
  }
}
