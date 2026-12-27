import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Invitation, Prisma, Role } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { areEmailsEnabled } from '../config/env';
import { PrismaService } from '../prisma.service';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';
import { hashPassword } from './password';
import { describeRights } from './permissions';
import { hashSecretToken } from './secret-token';
import { enterWorkspace } from './session-workspace';
import { IssuedSession, SessionsService } from './sessions.service';

export type InvitationPreview = {
  companyName: string;
  email: string;
  role: Role;
  /** They sign in to accept it, instead of choosing a password. */
  hasAccount: boolean;
};

/** The side of the person invited. */
@Injectable()
export class InvitationAcceptanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
  ) {}

  async preview(token: string): Promise<InvitationPreview> {
    const { tenant, email, role } = await this.find(this.prisma, token);

    return {
      companyName: tenant.settings?.companyName ?? tenant.name,
      email,
      role,
      hasAccount: (await this.prisma.user.count({ where: { email } })) > 0,
    };
  }

  /** For who has no account yet. */
  async accept(
    dto: AcceptInvitationDto,
    userAgent?: string,
  ): Promise<IssuedSession> {
    const password = await hashPassword(dto.password);

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const invitation = await this.claim(tx, dto.token);
        const { tenantId, email } = invitation;
        const user = await tx.user.create({
          data: {
            tenantId,
            email,
            password,
            name: dto.name,
            locale: dto.locale,
            // The link was opened from the mailbox, unless an admin gave it.
            emailVerifiedAt: areEmailsEnabled() ? new Date() : null,
          },
        });
        await join(tx, invitation, user.id);

        return user;
      });

      return await this.sessions.open(user, userAgent);
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Sign in to accept this invitation');
      }

      throw error;
    }
  }

  /**
   * For who already has an account, signed in with the invited address. Opens the
   * workspace in this session.
   */
  async join(userId: number, sessionId: number, token: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // An admin who removes them from their last workspace waits.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const { email } = await this.find(tx, token);

      if (email !== user.email) {
        throw new ForbiddenException(
          'This invitation is for another email address',
        );
      }

      const invitation = await this.claim(tx, token);
      const { tenantId } = invitation;

      if ((await tx.membership.count({ where: { tenantId, userId } })) > 0) {
        throw new ConflictException('You are already in this workspace');
      }

      await join(tx, invitation, userId);
      await enterWorkspace(tx, { sessionId, tenantId, userId });
    });
  }

  /** Of simultaneous requests with the same link, only one gets through. */
  private async claim(
    tx: Prisma.TransactionClient,
    token: string,
  ): Promise<Invitation> {
    const invitation = await this.find(tx, token);
    const { count } = await tx.invitation.deleteMany({
      where: { id: invitation.id, tokenHash: invitation.tokenHash },
    });

    if (count === 0) {
      throw new BadRequestException('Invalid or expired invitation');
    }

    return invitation;
  }

  private async find(client: Prisma.TransactionClient, token: string) {
    const invitation = await client.invitation.findUnique({
      where: { tokenHash: hashSecretToken(token) },
      include: {
        tenant: {
          select: { name: true, settings: { select: { companyName: true } } },
        },
      },
    });

    if (!invitation || invitation.expiresAt <= new Date()) {
      throw new BadRequestException('Invalid or expired invitation');
    }

    return invitation;
  }
}

async function join(
  tx: Prisma.TransactionClient,
  invitation: Invitation,
  userId: number,
): Promise<void> {
  const { email, extraPermissions, role, tenantId } = invitation;
  await tx.membership.create({
    data: { tenantId, userId, role, extraPermissions },
  });
  await tx.auditLog.create({
    data: {
      tenantId,
      actorUserId: userId,
      action: AuditLogAction.TeamInvitationAccepted,
      entityType: AuditLogEntityType.TeamMember,
      entityId: userId,
      metadata: { email, ...describeRights(invitation) },
    },
  });
}
