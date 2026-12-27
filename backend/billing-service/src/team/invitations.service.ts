import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Invitation, Prisma, Role } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import {
  addedTo,
  describeRights,
  Permission,
  rightsOf,
} from '../auth/permissions';
import { createSecretToken } from '../auth/secret-token';
import { lockTenant } from '../common/tenant/lock-tenant';
import { TenantContext } from '../common/tenant/tenant.context';
import { areEmailsEnabled, getFrontendUrl } from '../config/env';
import { invitationEmail } from '../email/account-emails';
import { EmailOutboxService } from '../email/email-outbox.service';
import { toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';
import { assertWithinLimits } from '../workspace-plan/workspace-limits';
import { CreateInvitationDto } from './dto/create-invitation.dto';

export type InvitationResponse = {
  id: number;
  email: string;
  role: Role;
  extraPermissions: Permission[];
  sentAt: Date;
  expiresAt: Date;
  isExpired: boolean;
};

export type SentInvitationResponse = InvitationResponse & {
  /** For the admin to hand over, only when this server sends no email. */
  link: string | null;
};

const VALID_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const RESEND_DELAY_MS = 60_000;
/** An invitation writes to anybody: a workspace cannot send them in bulk. */
const MAX_PENDING = 50;

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly emailVerification: EmailVerificationService,
    private readonly outbox: EmailOutboxService,
  ) {}

  async findAll(): Promise<InvitationResponse[]> {
    const invitations = await this.prisma.invitation.findMany({
      where: { tenantId: this.tenantContext.getTenantId() },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    });

    return invitations.map(toResponse);
  }

  async create({
    email,
    ...rights
  }: CreateInvitationDto): Promise<SentInvitationResponse> {
    const tenantId = this.tenantContext.getTenantId();
    await this.emailVerification.assertVerified(
      this.tenantContext.getActorUserId(),
    );

    const { invitation, token, emailId } = await this.prisma.$transaction(
      async (tx) => {
        await lockTenant(tx, tenantId);

        // Nothing is said about an account that has nothing to do with this
        // workspace: its owner joins with it.
        if (
          (await tx.membership.count({
            where: { tenantId, user: { email } },
          })) > 0
        ) {
          throw new ConflictException('This person is already in the team');
        }

        if ((await tx.invitation.count({ where: { tenantId, email } })) > 0) {
          throw new ConflictException('This person is already invited');
        }

        if (
          (await tx.invitation.count({ where: { tenantId } })) >= MAX_PENDING
        ) {
          throw new ConflictException(
            `A workspace can have ${MAX_PENDING} pending invitations at most`,
          );
        }

        await assertWithinLimits(tx, tenantId, { members: 1 });
        const { token, tokenHash } = createSecretToken();
        const invitation = await tx.invitation.create({
          data: {
            tenantId,
            email,
            ...rightsOf(rights),
            tokenHash,
            expiresAt: expiration(),
            invitedByUserId: this.tenantContext.getActorUserId(),
          },
        });

        const emailId = await this.send(tx, invitation, token);

        return { invitation, token, emailId };
      },
    );

    this.outbox.deliverSoon(emailId);

    return toSentResponse(invitation, token);
  }

  /** A new link: the previous one stops working. */
  async resend(id: number): Promise<SentInvitationResponse> {
    const tenantId = this.tenantContext.getTenantId();
    await this.emailVerification.assertVerified(
      this.tenantContext.getActorUserId(),
    );

    const { invitation, token, emailId } = await this.prisma.$transaction(
      async (tx) => {
        await lockTenant(tx, tenantId);
        const existing = await this.findOrThrow(tx, id);

        if (Date.now() - existing.sentAt.getTime() < RESEND_DELAY_MS) {
          throw new HttpException(
            'This invitation was just sent. Wait a minute before sending it again.',
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }

        // An expired one no longer had a place.
        if (existing.expiresAt <= new Date()) {
          await assertWithinLimits(tx, tenantId, { members: 1 });
        }

        const { token, tokenHash } = createSecretToken();
        const invitation = await tx.invitation.update({
          where: { id: existing.id },
          data: { tokenHash, expiresAt: expiration(), sentAt: new Date() },
        });

        const emailId = await this.send(tx, invitation, token);

        return { invitation, token, emailId };
      },
    );

    this.outbox.deliverSoon(emailId);

    return toSentResponse(invitation, token);
  }

  async revoke(id: number): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, this.tenantContext.getTenantId());
      const invitation = await this.findOrThrow(tx, id);
      const { count } = await tx.invitation.deleteMany({ where: { id } });

      if (count === 0) {
        throw notFound(id);
      }

      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.TeamInvitationRevoked,
          entityType: AuditLogEntityType.Invitation,
          entityId: id,
          metadata: {
            email: invitation.email,
            ...describeRights(invitation),
          },
        },
      ]);
    });
  }

  private async send(
    tx: Prisma.TransactionClient,
    invitation: Invitation,
    token: string,
  ): Promise<number> {
    const { id, tenantId, email, role, expiresAt } = invitation;
    const [tenant, inviter] = await Promise.all([
      tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { name: true, settings: { select: { companyName: true } } },
      }),
      tx.user.findUniqueOrThrow({
        where: { id: this.tenantContext.getActorUserId() },
        select: { id: true, locale: true },
      }),
    ]);
    await this.auditLogs.recordIn(tx, [
      {
        action: AuditLogAction.TeamInvitationSent,
        entityType: AuditLogEntityType.Invitation,
        entityId: id,
        metadata: { email, ...describeRights(invitation) },
      },
    ]);

    return this.outbox.queue(tx, {
      tenantId,
      kind: 'invitation',
      recipient: email,
      requestedByUserId: inviter.id,
      expiresAt,
      ...invitationEmail(toLocale(inviter.locale), {
        companyName: tenant.settings?.companyName ?? tenant.name,
        role,
        url: invitationUrl(token),
        days: VALID_DAYS,
      }),
    });
  }

  private async findOrThrow(
    tx: Prisma.TransactionClient,
    id: number,
  ): Promise<Invitation> {
    const invitation = await tx.invitation.findFirst({
      where: { id, tenantId: this.tenantContext.getTenantId() },
    });

    if (!invitation) {
      throw notFound(id);
    }

    return invitation;
  }
}

function notFound(id: number): NotFoundException {
  return new NotFoundException(`Invitation with id=${id} not found`);
}

function expiration(): Date {
  return new Date(Date.now() + VALID_DAYS * DAY_MS);
}

function toResponse(invitation: Invitation): InvitationResponse {
  const { id, email, role, sentAt, expiresAt } = invitation;

  return {
    id,
    email,
    role,
    extraPermissions: addedTo(invitation),
    sentAt,
    expiresAt,
    isExpired: expiresAt <= new Date(),
  };
}

function toSentResponse(
  invitation: Invitation,
  token: string,
): SentInvitationResponse {
  return {
    ...toResponse(invitation),
    link: areEmailsEnabled() ? null : invitationUrl(token),
  };
}

function invitationUrl(token: string): string {
  return `${getFrontendUrl()}/accept-invitation?token=${token}`;
}
