import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { inSupport, SessionsService } from '../auth/sessions.service';
import type { LoginResponse } from '../auth/types/auth-response.type';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma.service';
import { PlatformJournal } from './platform-journal.service';

/**
 * The staff in the workspace of a company, which let it in. The session of the
 * staff only points to that access: when it ends, so does the visit.
 */
@Injectable()
export class SupportSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly journal: PlatformJournal,
  ) {}

  async enter(
    staff: AuthenticatedUser,
    tenantId: number,
    reason: string,
  ): Promise<LoginResponse> {
    const user = await this.prisma.$transaction(async (tx) => {
      const grant = await tx.supportGrant.findFirst({
        where: { tenantId, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { expiresAt: 'desc' },
      });

      if (!grant) {
        throw new ForbiddenException(
          'This company did not give access to the support',
        );
      }

      const session = await tx.userSession.update({
        where: { id: staff.sessionId, userId: staff.id },
        data: { supportGrantId: grant.id },
        include: { user: true },
      });
      await this.record(tx, staff.id, tenantId, 'support.entered', reason);

      return session.user;
    });

    return {
      accessToken: this.sessions.signAccessToken(
        inSupport(user, tenantId),
        staff.sessionId,
      ),
    };
  }

  /** Back to the workspace of the staff. */
  async leave(staff: AuthenticatedUser): Promise<LoginResponse> {
    if (!staff.supportGrantId) {
      throw new ConflictException('You are not in the workspace of a company');
    }

    const user = await this.prisma.$transaction(async (tx) => {
      const session = await tx.userSession.update({
        where: { id: staff.sessionId, userId: staff.id },
        data: { supportGrantId: null },
        include: { user: true },
      });
      await this.record(tx, staff.id, staff.tenantId, 'support.left');

      return session.user;
    });

    return {
      accessToken: this.sessions.signAccessToken(user, staff.sessionId),
    };
  }

  private async record(
    tx: Prisma.TransactionClient,
    staffUserId: number,
    tenantId: number,
    action: 'support.entered' | 'support.left',
    reason?: string,
  ): Promise<void> {
    await this.journal.record(tx, { staffUserId, tenantId, action, reason });
    await tx.auditLog.create({
      data: {
        tenantId,
        action:
          action === 'support.entered'
            ? AuditLogAction.SupportSessionStarted
            : AuditLogAction.SupportSessionEnded,
        entityType: AuditLogEntityType.Workspace,
        entityId: tenantId,
        metadata: { by: 'RevenueOps', ...(reason && { reason }) },
      },
    });
  }
}
