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
import { PERMISSIONS, permissionsOf } from './permissions';
import { createSecretToken, hashSecretToken } from './secret-token';
import { workspaceOf } from './session-workspace';
import { activeGrant } from './support-grant';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Without any use, a session ends. */
const IDLE_MS = 7 * DAY_MS;
/** Even used every day, a session ends: the user signs in again. */
const MAX_AGE_MS = 30 * DAY_MS;
/** Two tabs can refresh at once, or a reload can lose the new cookie. */
const REUSE_GRACE_MS = 30_000;

type SessionUser = Pick<User, 'id' | 'tenantId' | 'tokenVersion'>;

export type IssuedSession = {
  accessToken: string;
  /** To put in the cookie. */
  refresh: { token: string; expiresAt: Date };
};

const WITH_WORKSPACE = {
  supportGrant: true,
  user: {
    select: { id: true, tenantId: true, tokenVersion: true, isStaff: true },
  },
} satisfies Prisma.UserSessionInclude;

type Session = Prisma.UserSessionGetPayload<{ include: typeof WITH_WORKSPACE }>;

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

  /** In the workspace that the user was in the last time. */
  async open(user: SessionUser, userAgent?: string): Promise<IssuedSession> {
    const memberships = await this.prisma.membership.findMany({
      where: { userId: user.id },
      orderBy: { id: 'asc' },
      select: { tenantId: true, tenant: { select: { closedAt: true } } },
    });
    const open = memberships.filter(({ tenant }) => !tenant.closedAt);
    const workspace =
      open.find(({ tenantId }) => tenantId === user.tenantId) ?? open.at(0);

    if (!workspace) {
      // Only told to somebody who gave the right password.
      throw new ForbiddenException(
        memberships.length > 0
          ? 'This workspace is closed'
          : 'You are not a member of any workspace',
      );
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
          tenantId: workspace.tenantId,
          tokenHash,
          tokenVersion: user.tokenVersion,
          expiresAt,
          userAgent: userAgent?.slice(0, 300),
        },
        include: WITH_WORKSPACE,
      }),
    ]);

    return {
      accessToken: await this.signFor(session),
      refresh: { token, expiresAt },
    };
  }

  async refresh(token: string): Promise<IssuedSession> {
    const tokenHash = hashSecretToken(token);
    const next = nextToken(token);
    const session = await this.prisma.userSession.findFirst({
      where: { OR: [{ tokenHash }, { previousTokenHash: tokenHash }] },
      include: WITH_WORKSPACE,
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

    const accessToken = await this.signFor(session);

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

  /** After a change of the session: its workspace, its version, the support. */
  async issueAccessToken(id: number): Promise<string> {
    return this.signFor(
      await this.prisma.userSession.findUniqueOrThrow({
        where: { id },
        include: WITH_WORKSPACE,
      }),
    );
  }

  /** The guards read the rights again: those of the token are for the screens. */
  private async signFor(session: Session): Promise<string> {
    const { user } = session;
    // The staff reads the workspace of a company as an admin.
    const support = user.isStaff ? activeGrant(session.supportGrant) : null;
    const tenantId = support?.tenantId ?? workspaceOf(session);
    const membership = support
      ? null
      : await this.prisma.membership.findFirst({
          where: { userId: user.id, tenantId, tenant: { closedAt: null } },
        });

    if (!support && !membership) {
      throw new UnauthorizedException('Invalid session');
    }

    return this.jwt.sign({
      sub: user.id,
      sid: session.id,
      tenantId,
      role: membership?.role ?? 'ADMIN',
      permissions: membership ? permissionsOf(membership) : PERMISSIONS,
      // Not that of the user, which a new password may have just changed.
      tokenVersion: session.tokenVersion,
    });
  }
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
