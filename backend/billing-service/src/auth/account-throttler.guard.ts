import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';
import type { Request } from 'express';
import { hashSecretToken } from './secret-token';

/** Higher than for one address: a stranger must not easily lock a user out. */
const ACCOUNT_LIMIT_FACTOR = 4;

/**
 * A limit for each account: many addresses cannot try the passwords of one
 * user, or fill a mailbox.
 */
@Injectable()
export class AccountThrottlerGuard extends ThrottlerGuard {
  protected handleRequest(request: ThrottlerRequest): Promise<boolean> {
    return super.handleRequest({
      ...request,
      limit: request.limit * ACCOUNT_LIMIT_FACTOR,
    });
  }

  protected getTracker(req: Request): Promise<string> {
    const { email } = (req.body ?? {}) as { email?: unknown };
    const account = typeof email === 'string' ? email.trim().toLowerCase() : '';

    return Promise.resolve(`account:${hashSecretToken(account)}`);
  }
}
