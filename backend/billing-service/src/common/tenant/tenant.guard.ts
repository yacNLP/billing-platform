import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';

import { IS_PUBLIC_KEY } from '../../auth/public.decorator';
import { PERMISSIONS, permissionsOf } from '../../auth/permissions';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.type';
import { workspaceOf } from '../../auth/session-workspace';
import { activeGrant } from '../../auth/support-grant';
import { PrismaService } from '../../prisma.service';
import { getWorkspaceAccess } from '../../workspace-plan/workspace-access';

export interface TenantRequest extends Request {
  tenantId?: number;
  user?: AuthenticatedUser;
}

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    //  Allow public routes (e.g. /auth/login)
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    // Get request after JwtAuthGuard
    const request = context.switchToHttp().getRequest<TenantRequest>();
    const user = request.user;

    // Enforce tenant presence
    if (!user || !user.tenantId) {
      throw new ForbiddenException('Tenant not resolved');
    }

    const { id: userId, tenantId } = user;
    const [session, tenant] = await Promise.all([
      this.prisma.userSession.findFirst({
        where: {
          id: user.sessionId,
          userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: {
          tenantId: true,
          user: {
            select: {
              tenantId: true,
              isStaff: true,
              tokenVersion: true,
              twoFactor: { select: { confirmedAt: true } },
            },
          },
          supportGrant: true,
        },
      }),
      // The one that the token names: it is only used once the session agrees.
      this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          closedAt: true,
          requiresTwoFactor: true,
          plan: true,
          memberships: { where: { userId } },
        },
      }),
    ]);

    if (
      !session ||
      !tenant ||
      tenant.closedAt ||
      session.user.tokenVersion !== user.tokenVersion
    ) {
      throw new UnauthorizedException('Invalid session');
    }

    const support = session.user.isStaff
      ? activeGrant(session.supportGrant)
      : null;
    const [membership] = tenant.memberships;

    // Also when the session went to another workspace, when the member was just
    // removed, or when the company has ended the access of the support.
    if (
      tenantId !== (support?.tenantId ?? workspaceOf(session)) ||
      (!support && !membership)
    ) {
      throw new UnauthorizedException('Invalid session');
    }

    // The database is authoritative: a change of role applies immediately
    // instead of waiting for the access token to expire. The support reads what
    // an admin reads, and changes nothing: see AccessGuard.
    user.role = support ? 'ADMIN' : membership.role;
    user.permissions = support ? [...PERMISSIONS] : permissionsOf(membership);
    user.isOwner = !support && membership.isOwner;
    user.isStaff = session.user.isStaff;
    user.hasTwoFactor = Boolean(session.user.twoFactor?.confirmedAt);
    user.supportGrantId = support?.id ?? null;
    user.isWorkspaceReadOnly = getWorkspaceAccess(tenant.plan).isReadOnly;
    user.isTwoFactorRequired = !support && tenant.requiresTwoFactor;

    // Inject tenantId for downstream usage (TenantContext, Prisma, services)
    request.tenantId = user.tenantId;

    return true;
  }
}
