import {
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'crypto';
import { Prisma, User } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { getJwtSecret } from './jwt-secret';
import { createSecretToken, hashSecretToken } from './secret-token';
import { activeGrant } from './support-grant';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Without any use, a session ends. */
const IDLE_MS = 7 * DAY_MS;
/** Even used every day, a session ends: the user signs in again. */
const MAX_AGE_MS = 30 * DAY_MS;
/** Two tabs can refresh at once, or a reload can lose the new cookie. */
const REUSE_GRACE_MS = 30_000;

type SessionUser = Pick<User, 'id' | 'tenantId' | 'role' | 'tokenVersion'>;

export type IssuedSession = {
  accessToken: string;
  /** To put in the cookie. */
  refresh: { token: string; expiresAt: Date };
};

const SESSION_USER = {
  id: true,
  tenantId: true,
  role: true,
  tokenVersion: true,
  isStaff: true,
} satisfies Prisma.UserSelect;

/**
 * A session is a row that can be revoked. The access token is short-lived and
 * kept in memory by the dashboard. The refresh token stays in an HttpOnly
 * cookie, and changes each time it is used.
 */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async open(user: SessionUser, userAgent?: string): Promise<IssuedSession> {
    const { closedAt } = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: user.tenantId },
      select: { closedAt: true },
    });

    if (closedAt) {
      // Only told to somebody who gave the right password.
      throw new ForbiddenException('This workspace is closed');
    }

    const { token, tokenHash } = createSecretToken();
    const now = Date.now();
    const expiresAt = new Date(now + IDLE_MS);

    const [, session] = await this.prisma.$transaction([
      this.prisma.userSession.deleteMany({
        where: {
          userId: user.id,
          OR: [
            { expiresAt: { lt: new Date(now) } },
            { revokedAt: { not: null } },
          ],
        },
      }),
      this.prisma.userSession.create({
        data: {
          userId: user.id,
          tokenHash,
          tokenVersion: user.tokenVersion,
          expiresAt,
          userAgent: userAgent?.slice(0, 300),
        },
      }),
    ]);

    return {
      accessToken: this.signAccessToken(user, session.id),
      refresh: { token, expiresAt },
    };
  }

  async refresh(token: string): Promise<IssuedSession> {
    const tokenHash = hashSecretToken(token);
    const next = nextToken(token);
    const session = await this.prisma.userSession.findFirst({
      where: { OR: [{ tokenHash }, { previousTokenHash: tokenHash }] },
      include: { supportGrant: true, user: { select: SESSION_USER } },
    });
    const now = new Date();

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= now ||
      session.tokenVersion !== session.user.tokenVersion
    ) {
      throw new UnauthorizedException('Invalid session');
    }

    const support = session.user.isStaff
      ? activeGrant(session.supportGrant)
      : null;
    const accessToken = this.signAccessToken(
      support ? inSupport(session.user, support.tenantId) : session.user,
      session.id,
    );

    if (session.tokenHash === tokenHash) {
      const expiresAt = new Date(
        Math.min(
          now.getTime() + IDLE_MS,
          session.createdAt.getTime() + MAX_AGE_MS,
        ),
      );
      // No row changes when another tab was faster: it stored the same token.
      await this.prisma.userSession.updateMany({
        where: { id: session.id, tokenHash, revokedAt: null },
        data: {
          tokenHash: hashSecretToken(next),
          previousTokenHash: tokenHash,
          refreshedAt: now,
          expiresAt,
        },
      });

      return { accessToken, refresh: { token: next, expiresAt } };
    }

    if (now.getTime() - session.refreshedAt.getTime() <= REUSE_GRACE_MS) {
      return {
        accessToken,
        refresh: { token: next, expiresAt: session.expiresAt },
      };
    }

    // The token was already used: somebody copied it. Neither the thief nor the
    // user keeps the session.
    await this.revoke({ id: session.id });
    this.logger.warn(
      `refresh token reused, session revoked id=${session.id} userId=${session.userId}`,
    );
    throw new UnauthorizedException('Invalid session');
  }

  async close(token: string): Promise<void> {
    const tokenHash = hashSecretToken(token);

    await this.revoke({
      OR: [{ tokenHash }, { previousTokenHash: tokenHash }],
    });
  }

  async revoke(
    where: Prisma.UserSessionWhereInput,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const { count } = await client.userSession.updateMany({
      where: { AND: [where, { revokedAt: null }] },
      data: { revokedAt: new Date() },
    });

    return count;
  }

  /** Those that can still be used, the most recent first. */
  findActive(userId: number) {
    return this.prisma.userSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: [{ refreshedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        userAgent: true,
        createdAt: true,
        refreshedAt: true,
      },
    });
  }

  signAccessToken(user: SessionUser, sessionId: number): string {
    return this.jwt.sign({
      sub: user.id,
      sid: sessionId,
      tenantId: user.tenantId,
      role: user.role,
      tokenVersion: user.tokenVersion,
    });
  }
}

/** The staff in the workspace of a company, which it reads as an admin. */
export function inSupport(user: SessionUser, tenantId: number): SessionUser {
  return { ...user, tenantId, role: 'ADMIN' };
}

/**
 * The token that replaces this one. Derived, so that the same token always gets
 * the same answer. Only the API can compute it.
 */
function nextToken(token: string): string {
  return createHmac('sha256', getJwtSecret())
    .update(`refresh:${token}`)
    .digest('hex');
}
