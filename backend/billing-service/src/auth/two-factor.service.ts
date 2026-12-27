import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Prisma, TwoFactor, User } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { open, seal } from '../common/secret-box';
import { getTwoFactorKey } from '../config/env';
import { securityNoticeEmail, SecurityNotice } from '../email/account-emails';
import { EmailOutboxService } from '../email/email-outbox.service';
import { toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';
import { auditAccount } from './account-audit';
import { hashSecretToken } from './secret-token';
import { SessionsService } from './sessions.service';
import { createTotpSecret, findTotpStep, toBase32, totpUrl } from './totp';

const RECOVERY_CODES = 10;
/** Whoever tries codes already has the password: a few mistakes are enough. */
const MAX_FAILURES = 5;
const BLOCK_MS = 15 * 60_000;
const WRONG_CODE = 'The code is not correct';
const BLOCKED = 'Too many wrong codes. Try again in 15 minutes.';

export type TwoFactorStatus = {
  /** False when this server has no key to encrypt the secrets. */
  isAvailable: boolean;
  isEnabled: boolean;
  recoveryCodesLeft: number;
};

export type TwoFactorSetup = {
  /** To type by hand, when the QR code cannot be read. */
  secret: string;
  url: string;
};

export type RecoveryCodes = { recoveryCodes: string[] };

/** The second step of the sign in. */
@Injectable()
export class TwoFactorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: EmailOutboxService,
    private readonly sessions: SessionsService,
  ) {}

  async isEnabled(userId: number): Promise<boolean> {
    const count = await this.prisma.twoFactor.count({
      where: { userId, confirmedAt: { not: null } },
    });

    return count > 0;
  }

  async getStatus(userId: number): Promise<TwoFactorStatus> {
    const twoFactor = await this.prisma.twoFactor.findUnique({
      where: { userId },
      select: {
        confirmedAt: true,
        _count: { select: { recoveryCodes: { where: { usedAt: null } } } },
      },
    });

    return {
      isAvailable: getTwoFactorKey() !== null,
      isEnabled: Boolean(twoFactor?.confirmedAt),
      recoveryCodesLeft: twoFactor?._count.recoveryCodes ?? 0,
    };
  }

  /** A new secret. The sign in does not change before the first code. */
  async start(user: User): Promise<TwoFactorSetup> {
    const key = getTwoFactorKey();

    if (!key) {
      throw new ConflictException(
        'Two-factor authentication is not configured on this server',
      );
    }

    const secret = createTotpSecret();
    const sealed = seal(secret, key, user.id);

    await this.prisma.$transaction(async (tx) => {
      await tx.twoFactor.createMany({
        data: { userId: user.id, secret: sealed },
        skipDuplicates: true,
      });
      const { count } = await tx.twoFactor.updateMany({
        where: { userId: user.id, confirmedAt: null },
        data: { secret: sealed },
      });

      if (count === 0) {
        throw new ConflictException('Two-factor authentication is already on');
      }
    });

    return { secret, url: totpUrl(secret, user.email) };
  }

  /** Ends the other sessions, which were opened without a code. */
  async confirm(
    user: User,
    code: string,
    sessionId: number,
  ): Promise<RecoveryCodes> {
    const { recoveryCodes, noticeId } = await this.prisma.$transaction(
      async (tx) => {
        const twoFactor = await lock(tx, user.id);

        if (!twoFactor || twoFactor.confirmedAt) {
          throw new ConflictException(
            'Start the two-factor authentication again',
          );
        }

        const lastStep = findStep(twoFactor, code);

        // Nothing to try here: whoever started has just been given the secret.
        if (lastStep === null) {
          throw new BadRequestException(WRONG_CODE);
        }

        await tx.twoFactor.update({
          where: { userId: user.id },
          data: { confirmedAt: new Date(), lastStep },
        });
        await this.sessions.revoke(
          { userId: user.id, id: { not: sessionId } },
          tx,
        );

        return {
          recoveryCodes: await replaceRecoveryCodes(tx, user.id),
          noticeId: await this.report(
            tx,
            user,
            AuditLogAction.AuthTwoFactorEnabled,
            'twoFactorOn',
          ),
        };
      },
    );

    this.outbox.deliverSoon(noticeId);

    return { recoveryCodes };
  }

  /** The previous ones stop working. */
  async renewRecoveryCodes(user: User, code: string): Promise<RecoveryCodes> {
    await this.assertCode(user, code);

    return this.prisma.$transaction(async (tx) => {
      const recoveryCodes = await replaceRecoveryCodes(tx, user.id);
      await auditAccount(tx, user, AuditLogAction.AuthRecoveryCodesRenewed);

      return { recoveryCodes };
    });
  }

  async disable(user: User, code: string): Promise<void> {
    await this.assertCode(user, code);
    const noticeId = await this.prisma.$transaction(async (tx) => {
      await tx.twoFactor.deleteMany({ where: { userId: user.id } });

      return this.report(
        tx,
        user,
        AuditLogAction.AuthTwoFactorDisabled,
        'twoFactorOff',
      );
    });

    this.outbox.deliverSoon(noticeId);
  }

  /**
   * Accepts a code of the application, or a recovery code. Each one works once,
   * even for two requests at the same time.
   */
  async verify(user: User, code: string): Promise<'ok' | 'wrong' | 'blocked'> {
    const { result, noticeId } = await this.prisma.$transaction(async (tx) => {
      const twoFactor = await lock(tx, user.id);

      if (!twoFactor?.confirmedAt) {
        return { result: 'wrong' as const };
      }

      if (twoFactor.blockedUntil && twoFactor.blockedUntil > new Date()) {
        return { result: 'blocked' as const };
      }

      const step = findStep(twoFactor, code);
      const isRecovery =
        step === null && (await useRecoveryCode(tx, user, code));

      if (step !== null || isRecovery) {
        await tx.twoFactor.update({
          where: { userId: user.id },
          data: { failures: 0, ...(step !== null && { lastStep: step }) },
        });

        return {
          result: 'ok' as const,
          noticeId: isRecovery
            ? await this.report(
                tx,
                user,
                AuditLogAction.AuthRecoveryCodeUsed,
                'recoveryCode',
              )
            : undefined,
        };
      }

      const isBlocked = twoFactor.failures + 1 >= MAX_FAILURES;
      await tx.twoFactor.update({
        where: { userId: user.id },
        data: isBlocked
          ? { failures: 0, blockedUntil: new Date(Date.now() + BLOCK_MS) }
          : { failures: { increment: 1 } },
      });

      return {
        result: isBlocked ? ('blocked' as const) : ('wrong' as const),
        noticeId: isBlocked
          ? await this.report(
              tx,
              user,
              AuditLogAction.AuthTwoFactorBlocked,
              'wrongCodes',
            )
          : undefined,
      };
    });

    if (noticeId !== undefined) {
      this.outbox.deliverSoon(noticeId);
    }

    return result;
  }

  private async assertCode(user: User, code: string): Promise<void> {
    const result = await this.verify(user, code);

    if (result === 'blocked') {
      throw tooManyCodes();
    }

    if (result === 'wrong') {
      // Not a 401, which ends the session in the dashboard.
      throw new BadRequestException(WRONG_CODE);
    }
  }

  private async report(
    tx: Prisma.TransactionClient,
    user: User,
    action: AuditLogAction,
    notice: SecurityNotice,
  ): Promise<number> {
    await auditAccount(tx, user, action);

    return this.outbox.queue(tx, {
      tenantId: user.tenantId,
      kind: 'security_notice',
      recipient: user.email,
      ...securityNoticeEmail(toLocale(user.locale), notice),
    });
  }
}

export function tooManyCodes(): HttpException {
  return new HttpException(BLOCKED, HttpStatus.TOO_MANY_REQUESTS);
}

async function lock(
  tx: Prisma.TransactionClient,
  userId: number,
): Promise<TwoFactor | null> {
  await tx.$queryRaw`
    SELECT "userId" FROM "TwoFactor" WHERE "userId" = ${userId} FOR UPDATE`;

  return tx.twoFactor.findUnique({ where: { userId } });
}

/** Null for a wrong code, and for one that was already used. */
function findStep(twoFactor: TwoFactor, code: string): number | null {
  const key = getTwoFactorKey();

  // Without the key, only the recovery codes still work.
  if (!key) {
    return null;
  }

  const step = findTotpStep(
    open(twoFactor.secret, key, twoFactor.userId),
    code.replace(/\s/g, ''),
  );

  return step !== null && step > twoFactor.lastStep ? step : null;
}

async function useRecoveryCode(
  tx: Prisma.TransactionClient,
  { id: userId }: User,
  code: string,
): Promise<boolean> {
  const { count } = await tx.recoveryCode.updateMany({
    where: { userId, codeHash: hashRecoveryCode(code), usedAt: null },
    data: { usedAt: new Date() },
  });

  return count > 0;
}

async function replaceRecoveryCodes(
  tx: Prisma.TransactionClient,
  userId: number,
): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODES }, () =>
    toBase32(randomBytes(10)).replace(/(.{4})(?=.)/g, '$1-'),
  );
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.recoveryCode.createMany({
    data: codes.map((code) => ({ userId, codeHash: hashRecoveryCode(code) })),
  });

  return codes;
}

function hashRecoveryCode(code: string): string {
  return hashSecretToken(code.replace(/[\s-]/g, '').toUpperCase());
}
