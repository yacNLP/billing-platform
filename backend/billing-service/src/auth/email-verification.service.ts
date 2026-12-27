import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma, User } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { areEmailsEnabled, getFrontendUrl } from '../config/env';
import {
  emailVerificationEmail,
  securityNoticeEmail,
} from '../email/account-emails';
import { EmailOutboxService } from '../email/email-outbox.service';
import { toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';
import { createSecretToken, hashSecretToken } from './secret-token';

const VALID_HOURS = 24;
const HOUR_MS = 60 * 60 * 1000;
const RESEND_DELAY_MS = 60_000;

const INVALID_LINK = 'Invalid or expired verification link';

/** Proves that a user receives the emails of an address. */
@Injectable()
export class EmailVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: EmailOutboxService,
  ) {}

  /** Replaces the previous link. Returns the email to send after the commit. */
  async request(
    tx: Prisma.TransactionClient,
    user: Pick<User, 'id' | 'tenantId' | 'locale'>,
    email: string,
  ): Promise<number> {
    const { token, tokenHash } = createSecretToken();
    const expiresAt = new Date(Date.now() + VALID_HOURS * HOUR_MS);

    await tx.emailVerificationToken.deleteMany({ where: { userId: user.id } });
    await tx.emailVerificationToken.create({
      data: { userId: user.id, email, tokenHash, expiresAt },
    });

    return this.outbox.queue(tx, {
      tenantId: user.tenantId,
      kind: 'email_verification',
      recipient: email,
      expiresAt,
      ...emailVerificationEmail(
        toLocale(user.locale),
        `${getFrontendUrl()}/verify-email?token=${token}`,
        VALID_HOURS,
      ),
    });
  }

  /** False when a link was sent less than a minute ago. */
  async canRequest(userId: number): Promise<boolean> {
    const recent = await this.prisma.emailVerificationToken.count({
      where: {
        userId,
        createdAt: { gt: new Date(Date.now() - RESEND_DELAY_MS) },
      },
    });

    return recent === 0;
  }

  async verify(token: string): Promise<void> {
    const tokenHash = hashSecretToken(token);

    try {
      const noticeId = await this.prisma.$transaction(async (tx) => {
        const found = await tx.emailVerificationToken.findUnique({
          where: { tokenHash },
          include: { user: true },
        });

        if (!found || found.expiresAt <= new Date()) {
          throw new BadRequestException(INVALID_LINK);
        }

        // Of two simultaneous requests, only one gets through.
        const claimed = await tx.emailVerificationToken.deleteMany({
          where: { id: found.id },
        });

        if (claimed.count === 0) {
          throw new BadRequestException(INVALID_LINK);
        }

        const { user, email } = found;
        const isNewAddress = email !== user.email;
        await tx.user.update({
          where: { id: user.id },
          data: { email, emailVerifiedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            tenantId: user.tenantId,
            actorUserId: user.id,
            action: isNewAddress
              ? AuditLogAction.AuthEmailChanged
              : AuditLogAction.AuthEmailVerified,
            entityType: AuditLogEntityType.Auth,
            entityId: user.id,
            metadata: { email },
          },
        });

        if (!isNewAddress) {
          return null;
        }

        // They were sent to the previous address.
        await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });

        return this.outbox.queue(tx, {
          tenantId: user.tenantId,
          kind: 'security_notice',
          recipient: user.email,
          ...securityNoticeEmail(toLocale(user.locale), 'email'),
        });
      });

      if (noticeId !== null) {
        this.outbox.deliverSoon(noticeId);
      }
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

  /**
   * Required before writing to other people: an account opened with somebody
   * else's address must not send anything.
   */
  async assertVerified(userId: number): Promise<void> {
    if (!areEmailsEnabled()) {
      return;
    }

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { emailVerifiedAt: true },
    });

    if (!user.emailVerifiedAt) {
      throw new ForbiddenException('Verify your email address first');
    }
  }
}
