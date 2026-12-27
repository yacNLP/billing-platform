import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CUSTOMER_ACTOR } from '../common/tenant/tenant.context';
import { forbidStorage, portalCookie } from './portal-cookie';
import { PortalSessionsService } from './portal-sessions.service';

type PortalRequest = Request & {
  tenantId?: number;
  actor?: typeof CUSTOMER_ACTOR;
  portalCustomerId?: number;
};

/**
 * Lets in the customers who opened the portal, and nobody else. The company and
 * the customer come from the session only, never from the request.
 */
@Injectable()
export class PortalGuard implements CanActivate {
  constructor(private readonly sessions: PortalSessionsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<PortalRequest>();
    const token = portalCookie.read(request);
    const session = token ? await this.sessions.find(token) : null;

    if (!session) {
      throw new UnauthorizedException('Invalid session');
    }

    request.tenantId = session.tenantId;
    request.actor = CUSTOMER_ACTOR;
    request.portalCustomerId = session.customerId;
    forbidStorage(http.getResponse<Response>());

    return true;
  }
}

/** The customer of the session that PortalGuard checked. */
export const PortalCustomer = createParamDecorator(
  (_: unknown, context: ExecutionContext): number => {
    const { portalCustomerId } = context
      .switchToHttp()
      .getRequest<PortalRequest>();

    if (!portalCustomerId) {
      throw new UnauthorizedException('Invalid session');
    }

    return portalCustomerId;
  },
);
