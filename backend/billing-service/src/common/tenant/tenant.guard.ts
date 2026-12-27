import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { Request } from 'express';

import { IS_PUBLIC_KEY } from '../../auth/public.decorator';
import { Role } from '../../auth/role.enum';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.type';
import { activeGrant } from '../../auth/support-grant';
import { PrismaService } from '../../prisma.service';
import { getWorkspaceAccess } from '../../workspace-plan/workspace-access';

export interface TenantRequest extends Request {
  tenantId?: number;
  user?: AuthenticatedUser;
}

const WORKSPACE = {
  tenantId: true,
  tenant: { select: { plan: true } },
} satisfies Prisma.UserSelect & Prisma.SupportGrantSelect;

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

    const session = await this.prisma.userSession.findFirst({
      where: {
        id: user.sessionId,
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        user: {
          select: {
            isOwner: true,
            isStaff: true,
            role: true,
            tokenVersion: true,
            ...WORKSPACE,
          },
        },
        supportGrant: {
          select: { id: true, expiresAt: true, revokedAt: true, ...WORKSPACE },
        },
      },
    });
    const persistedUser = session?.user;

    if (!persistedUser || persistedUser.tokenVersion !== user.tokenVersion) {
      throw new UnauthorizedException('Invalid session');
    }

    const support = persistedUser.isStaff
      ? activeGrant(session.supportGrant)
      : null;
    const { tenant, tenantId } = support ?? persistedUser;

    // Also when the company has just ended the access of the support.
    if (tenantId !== user.tenantId) {
      throw new UnauthorizedException('Invalid session');
    }

    // The database is authoritative: a role change applies immediately instead
    // of waiting for the access token to expire. The support reads what an admin
    // reads, and changes nothing: see AccessGuard.
    user.role =
      support || persistedUser.role === 'ADMIN' ? Role.ADMIN : Role.USER;
    user.isOwner = !support && persistedUser.isOwner;
    user.isStaff = persistedUser.isStaff;
    user.supportGrantId = support?.id ?? null;
    user.isWorkspaceReadOnly = getWorkspaceAccess(tenant.plan).isReadOnly;

    // Inject tenantId for downstream usage (TenantContext, Prisma, services)
    request.tenantId = user.tenantId;

    return true;
  }
}
