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
import { Role } from '../../auth/role.enum';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.type';
import { PrismaService } from '../../prisma.service';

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

    const session = await this.prisma.userSession.findFirst({
      where: {
        id: user.sessionId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { id: user.id, tenantId: user.tenantId },
      },
      select: { user: { select: { role: true, tokenVersion: true } } },
    });
    const persistedUser = session?.user;

    if (!persistedUser || persistedUser.tokenVersion !== user.tokenVersion) {
      throw new UnauthorizedException('Invalid session');
    }

    // The database is authoritative: a role change applies immediately instead
    // of waiting for the access token to expire.
    user.role = persistedUser.role === 'ADMIN' ? Role.ADMIN : Role.USER;

    // Inject tenantId for downstream usage (TenantContext, Prisma, services)
    request.tenantId = user.tenantId;

    return true;
  }
}
