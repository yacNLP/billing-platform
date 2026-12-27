import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { areEmailsEnabled } from '../config/env';
import { PrismaService } from '../prisma.service';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';
import { hashPassword } from './password';
import { hashSecretToken } from './secret-token';
import { IssuedSession, SessionsService } from './sessions.service';

export type InvitationPreview = {
  companyName: string;
  email: string;
  role: Role;
};

/** The side of the person invited, who has no account yet. */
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
    };
  }

  async accept(
    dto: AcceptInvitationDto,
    userAgent?: string,
  ): Promise<IssuedSession> {
    const password = await hashPassword(dto.password);

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const invitation = await this.find(tx, dto.token);
        const claimed = await tx.invitation.deleteMany({
          where: { id: invitation.id, tokenHash: invitation.tokenHash },
        });

        if (claimed.count === 0) {
          throw new BadRequestException('Invalid or expired invitation');
        }

        const { tenantId, email, role } = invitation;
        const user = await tx.user.create({
          data: {
            tenantId,
            email,
            role,
            password,
            name: dto.name,
            locale: dto.locale,
            // The link was opened from the mailbox, unless an admin gave it.
            emailVerifiedAt: areEmailsEnabled() ? new Date() : null,
          },
        });
        await tx.auditLog.create({
          data: {
            tenantId,
            actorUserId: user.id,
            action: AuditLogAction.TeamInvitationAccepted,
            entityType: AuditLogEntityType.TeamMember,
            entityId: user.id,
            metadata: { email, role },
          },
        });

        return user;
      });

      return await this.sessions.open(user, userAgent);
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email already registered');
      }

      throw error;
    }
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
