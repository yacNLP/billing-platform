import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { getCorsOrigins } from '../config/env';

/**
 * For the routes that only the cookie authenticates: another site must not call
 * them. The cookie is already SameSite, this also refuses the other subdomains.
 */
@Injectable()
export class TrustedOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const origin = context
      .switchToHttp()
      .getRequest<Request>()
      .header('origin');

    if (origin && !getCorsOrigins().includes(origin)) {
      throw new ForbiddenException('Origin not allowed');
    }

    return true;
  }
}
