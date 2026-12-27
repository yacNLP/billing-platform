import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../prisma.service';
import {
  ALLOWED_IN_SUPPORT_KEY,
  ALLOWED_WHEN_READ_ONLY_KEY,
  HIDDEN_FROM_SUPPORT_KEY,
  OWNER_ONLY_KEY,
  STAFF_ONLY_KEY,
} from './access.decorators';
import { AuthenticatedRequest } from './types/authenticated-request.type';
import { isEffectiveOwner } from './workspace-owner';

/**
 * What depends on more than the role: the owner, the staff, a workspace that is
 * read for support, and one whose plan has ended.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { method, user } = context
      .switchToHttp()
      .getRequest<Partial<AuthenticatedRequest> & { method: string }>();

    // A public route.
    if (!user) {
      return true;
    }

    const has = (key: string) =>
      this.reflector.getAllAndOverride<boolean>(key, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;
    const isChange = !['GET', 'HEAD', 'OPTIONS'].includes(method);

    if (has(STAFF_ONLY_KEY) && !user.isStaff) {
      return false;
    }

    if (user.supportGrantId) {
      if (isChange && !has(ALLOWED_IN_SUPPORT_KEY)) {
        throw new ForbiddenException(
          'The support can only read this workspace',
        );
      }

      if (has(HIDDEN_FROM_SUPPORT_KEY)) {
        throw new ForbiddenException('The support cannot read this');
      }

      return true;
    }

    if (
      has(OWNER_ONLY_KEY) &&
      !(await isEffectiveOwner(this.prisma, user.tenantId, user))
    ) {
      throw new ForbiddenException('Only the owner of the workspace can do it');
    }

    if (
      isChange &&
      user.isWorkspaceReadOnly &&
      !has(STAFF_ONLY_KEY) &&
      !has(ALLOWED_WHEN_READ_ONLY_KEY)
    ) {
      throw new HttpException(
        'This workspace is read-only until its subscription is paid',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    return true;
  }
}
