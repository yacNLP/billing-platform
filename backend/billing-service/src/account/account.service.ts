import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Role, User } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { EmailVerificationService } from '../auth/email-verification.service';
import { hashPassword, isPasswordValid } from '../auth/password';
import { Permission, PERMISSIONS, permissionsOf } from '../auth/permissions';
import { SessionsService } from '../auth/sessions.service';
import { activeGrant } from '../auth/support-grant';
import { TwoFactorService, TwoFactorStatus } from '../auth/two-factor.service';
import { isEffectiveOwner } from '../auth/workspace-owner';
import type { LoginResponse } from '../auth/types/auth-response.type';
import { TenantContext } from '../common/tenant/tenant.context';
import { areEmailsEnabled } from '../config/env';
import { securityNoticeEmail } from '../email/account-emails';
import { EmailOutboxService } from '../email/email-outbox.service';
import { Locale, toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';
import { ChangeEmailDto } from './dto/change-email.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateAccountDto } from './dto/update-account.dto';

export type AccountResponse = {
  id: number;
  email: string;
  name: string | null;
  locale: Locale;
  role: Role;
  permissions: Permission[];
  twoFactor: TwoFactorStatus & {
    /** Nothing else can be done before it is on. */
    isRequired: boolean;
  };
  isEmailVerified: boolean;
  /** Waits for its verification: the current address is still used. */
  pendingEmail: string | null;
  isOwner: boolean;
  /** Can open the internal administration of RevenueOps. */
  isStaff: boolean;
  /** Reads the workspace of a company, which let the support in until then. */
  supportUntil: Date | null;
  workspace: { id: number; name: string };
  /** False when this server sends no email: an address cannot be verified. */
  areEmailsEnabled: boolean;
};

export type SessionResponse = {
  id: number;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  isCurrent: boolean;
};

/** What a signed in user does on their own account, whatever their role. */
@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly sessions: SessionsService,
    private readonly emailVerification: EmailVerificationService,
    private readonly outbox: EmailOutboxService,
    private readonly twoFactor: TwoFactorService,
  ) {}

  async getAccount(): Promise<AccountResponse> {
    const tenantId = this.tenantContext.getTenantId();
    const userId = this.tenantContext.getActorUserId();
    const [user, tenant, session, twoFactor] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        include: {
          emailVerifications: {
            where: { expiresAt: { gt: new Date() } },
            select: { email: true },
          },
        },
      }),
      this.prisma.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        include: {
          settings: { select: { companyName: true } },
          memberships: { where: { userId } },
        },
      }),
      this.prisma.userSession.findUniqueOrThrow({
        where: { id: this.tenantContext.getSessionId() },
        select: { supportGrant: true },
      }),
      this.twoFactor.getStatus(userId),
    ]);
    const pending = user.emailVerifications.find(
      ({ email }) => email !== user.email,
    );
    // The staff keeps its own name in the workspace of a company.
    const support = user.isStaff ? activeGrant(session.supportGrant) : null;
    const [membership] = support ? [] : tenant.memberships;

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      locale: toLocale(user.locale),
      role: membership?.role ?? 'ADMIN',
      permissions: membership ? permissionsOf(membership) : [...PERMISSIONS],
      isOwner: membership
        ? await isEffectiveOwner(this.prisma, tenantId, membership)
        : false,
      isStaff: user.isStaff,
      supportUntil: support?.expiresAt ?? null,
      twoFactor: {
        ...twoFactor,
        isRequired:
          twoFactor.isAvailable &&
          !twoFactor.isEnabled &&
          !support &&
          tenant.requiresTwoFactor,
      },
      isEmailVerified: user.emailVerifiedAt !== null,
      pendingEmail: pending?.email ?? null,
      workspace: {
        id: tenantId,
        name: tenant.settings?.companyName ?? tenant.name,
      },
      areEmailsEnabled: areEmailsEnabled(),
    };
  }

  /** What is stored about the user. Never the password nor a token. */
  async exportPersonalData() {
    const userId = this.tenantContext.getActorUserId();

    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        locale: true,
        emailVerifiedAt: true,
        createdAt: true,
        twoFactor: { select: { confirmedAt: true } },
        memberships: {
          orderBy: { id: 'asc' },
          select: {
            role: true,
            isOwner: true,
            createdAt: true,
            tenant: { select: { id: true, name: true } },
          },
        },
        sessions: {
          orderBy: { id: 'asc' },
          select: {
            userAgent: true,
            createdAt: true,
            refreshedAt: true,
            expiresAt: true,
            revokedAt: true,
          },
        },
        auditLogs: {
          orderBy: { id: 'asc' },
          select: {
            action: true,
            entityType: true,
            entityId: true,
            createdAt: true,
          },
        },
      },
    });
  }

  async update(dto: UpdateAccountDto): Promise<AccountResponse> {
    await this.prisma.user.update({
      where: { id: this.tenantContext.getActorUserId() },
      data: { name: dto.name, locale: dto.locale },
    });

    return this.getAccount();
  }

  /** Ends the other sessions. Returns a token for this one. */
  async changePassword(dto: ChangePasswordDto): Promise<LoginResponse> {
    const user = await this.getUserWithPassword(dto.currentPassword);
    const sessionId = this.tenantContext.getSessionId();
    const password = await hashPassword(dto.newPassword);

    const noticeId = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: user.id },
        data: { password, tokenVersion: { increment: 1 } },
      });
      await this.sessions.revoke(
        { userId: user.id, id: { not: sessionId } },
        tx,
      );
      await tx.userSession.update({
        where: { id: sessionId },
        data: { tokenVersion: updated.tokenVersion },
      });
      // Whoever knew the previous password may have asked for these links.
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
      await tx.emailVerificationToken.deleteMany({
        where: { userId: user.id, email: { not: user.email } },
      });
      await this.audit(tx, user, AuditLogAction.AuthPasswordChanged);

      return this.outbox.queue(tx, {
        tenantId: user.tenantId,
        kind: 'security_notice',
        recipient: user.email,
        ...securityNoticeEmail(toLocale(user.locale), 'password'),
      });
    });

    this.outbox.deliverSoon(noticeId);

    return { accessToken: await this.sessions.issueAccessToken(sessionId) };
  }

  /** The address changes once the link sent to the new one is opened. */
  async changeEmail(dto: ChangeEmailDto): Promise<AccountResponse> {
    const user = await this.getUserWithPassword(dto.currentPassword);

    if (dto.email === user.email) {
      throw new BadRequestException('This is already your email address');
    }

    const existing = await this.prisma.user.count({
      where: { email: dto.email },
    });

    if (existing > 0) {
      throw new ConflictException('Email already registered');
    }

    await this.sendVerification(user, dto.email);

    return this.getAccount();
  }

  async resendVerification(): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: this.tenantContext.getActorUserId() },
      include: { emailVerifications: { select: { email: true } } },
    });
    const pending = user.emailVerifications.find(
      ({ email }) => email !== user.email,
    );

    if (user.emailVerifiedAt && !pending) {
      return;
    }

    await this.sendVerification(user, pending?.email ?? user.email);
  }

  async findSessions(): Promise<SessionResponse[]> {
    const currentId = this.tenantContext.getSessionId();
    const sessions = await this.sessions.findActive(
      this.tenantContext.getActorUserId(),
    );

    return sessions.map(({ id, userAgent, createdAt, refreshedAt }) => ({
      id,
      userAgent,
      createdAt,
      lastUsedAt: refreshedAt,
      isCurrent: id === currentId,
    }));
  }

  async revokeSession(id: number): Promise<void> {
    const userId = this.tenantContext.getActorUserId();
    const revoked = await this.revokeSessions({ id, userId });

    if (revoked === 0) {
      throw new NotFoundException(`Session with id=${id} not found`);
    }
  }

  async revokeOtherSessions(): Promise<void> {
    await this.revokeSessions({
      userId: this.tenantContext.getActorUserId(),
      id: { not: this.tenantContext.getSessionId() },
    });
  }

  private revokeSessions(
    where: Parameters<SessionsService['revoke']>[0],
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const count = await this.sessions.revoke(where, tx);

      if (count > 0) {
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.AuthSessionsRevoked,
            entityType: AuditLogEntityType.Auth,
            entityId: this.tenantContext.getActorUserId(),
            metadata: { sessions: count },
          },
        ]);
      }

      return count;
    });
  }

  private async sendVerification(user: User, email: string): Promise<void> {
    if (!(await this.emailVerification.canRequest(user.id))) {
      throw new HttpException(
        'An email was just sent. Wait a minute before asking for another one.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const emailId = await this.prisma.$transaction((tx) =>
      this.emailVerification.request(tx, user, email),
    );
    this.outbox.deliverSoon(emailId);
  }

  /** Of the signed in user, who gives it again before a sensitive change. */
  async getUserWithPassword(password: string): Promise<User> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: this.tenantContext.getActorUserId() },
    });

    if (!(await isPasswordValid(password, user.password))) {
      // Not a 401, which ends the session in the dashboard.
      throw new BadRequestException('The current password is not correct');
    }

    return user;
  }

  private audit(
    tx: Parameters<AuditLogsService['recordIn']>[0],
    user: User,
    action: AuditLogAction,
  ): Promise<void> {
    return this.auditLogs.recordIn(tx, [
      {
        action,
        entityType: AuditLogEntityType.Auth,
        entityId: user.id,
        metadata: { email: user.email },
      },
    ]);
  }
}
