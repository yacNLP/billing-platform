import type { Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../src/prisma.service';
import { PASSWORD } from '../utils/e2e-billing';
import {
  copyDatabase,
  dropDatabase,
  psql,
  sql,
  withAppOn,
} from '../utils/scratch-database';

jest.setTimeout(120_000);

const VALID = `access_valid_${process.pid}`;
const COPY = `access_copy_${process.pid}`;
const OPEN = 'prisma/rollback/older-version-sign-in-open.sql';
const CLOSE = 'prisma/rollback/older-version-sign-in-close.sql';
const NEW_PASSWORD = 'another-password-1';

type Company = 'open' | 'closed' | 'strict' | 'recent';
type Rights = { role: Role; isOwner?: boolean; extraPermissions?: string[] };

/**
 * The company that each user opened last, and their rights. `before` is the role
 * that they had when the memberships were created.
 */
const USERS: Record<
  string,
  {
    last: Company;
    before?: Role;
    hasTwoFactor?: boolean;
    memberships: Partial<Record<Company, Rights>>;
  }
> = {
  owner: {
    last: 'open',
    before: 'ADMIN',
    memberships: { open: { role: 'ADMIN', isOwner: true } },
  },
  demoted: {
    last: 'open',
    before: 'ADMIN',
    memberships: { open: { role: 'USER' } },
  },
  biller: {
    last: 'open',
    before: 'ADMIN',
    memberships: { open: { role: 'BILLING' } },
  },
  // That version shows the figures of the company to everybody.
  support: { last: 'open', memberships: { open: { role: 'SUPPORT' } } },
  informedSupport: {
    last: 'open',
    memberships: {
      open: { role: 'SUPPORT', extraPermissions: ['reports.read'] },
    },
  },
  twoFactor: {
    last: 'open',
    before: 'ADMIN',
    hasTwoFactor: true,
    memberships: { open: { role: 'ADMIN' } },
  },
  removed: { last: 'open', before: 'ADMIN', memberships: {} },
  closed: {
    last: 'closed',
    before: 'ADMIN',
    memberships: { closed: { role: 'ADMIN', isOwner: true } },
  },
  closedAndOpen: {
    last: 'closed',
    before: 'ADMIN',
    memberships: { closed: { role: 'ADMIN' }, open: { role: 'ACCOUNTANT' } },
  },
  strict: {
    last: 'strict',
    before: 'ADMIN',
    memberships: { strict: { role: 'ADMIN', isOwner: true } },
  },
  recent: {
    last: 'recent',
    memberships: { recent: { role: 'ADMIN', isOwner: true } },
  },
};
const emailOf = (user: string) => `${user}@example.com`.toLowerCase();

/** The queries of the version in production, e171885. */
const olderVersion = {
  /** AuthService.login: what its token would hold, or why there is none. */
  async signIn(user: string, password = PASSWORD) {
    const { status, stdout, stderr } = psql(
      COPY,
      '-Atqc',
      `SELECT "id", "password", "role"::text, "tenantId", "email", "createdAt"
       FROM "User" WHERE "email" = '${emailOf(user)}'`,
    );

    if (status !== 0) {
      return stderr.includes('column "password" does not exist')
        ? 'ERROR'
        : stderr;
    }

    const [, hash, role, tenantId] = stdout.trim().split('|');
    return (await bcrypt.compare(password, hash))
      ? `${role} of ${sql(COPY, `SELECT "name" FROM "Tenant" WHERE "id" = ${tenantId}`)}`
      : 'REFUSED';
  },

  /** AuthService.resetPassword, with a token sent to the address. */
  async resetPassword(user: string, password: string) {
    return psql(
      COPY,
      '-c',
      `UPDATE "User" SET "password" = '${await bcrypt.hash(password, 4)}'
       WHERE "email" = '${emailOf(user)}'`,
    );
  },

  /** TeamService.createMember, and the user of AuthService.signup. */
  async createUser(user: string, role: Role, company: string) {
    return psql(
      COPY,
      '-c',
      `INSERT INTO "User" ("email", "password", "role", "tenantId")
       SELECT '${emailOf(user)}', '${await bcrypt.hash(PASSWORD, 4)}', '${role}', "id"
       FROM "Tenant" WHERE "name" = '${company}'`,
    );
  },

  /** TeamService.updateMemberRole */
  updateRole: (user: string, role: Role) =>
    psql(
      COPY,
      '-c',
      `UPDATE "User" SET "role" = '${role}' WHERE "email" = '${emailOf(user)}'`,
    ),

  /** TeamService.deleteMember */
  deleteMember: (user: string) =>
    psql(COPY, '-c', `DELETE FROM "User" WHERE "email" = '${emailOf(user)}'`),
};

const run = (file: string) => {
  const result = psql(COPY, '-f', file);
  expect(result.stderr.replace(/^.*NOTICE.*$/gm, '').trim()).toBe('');
  expect(result.status).toBe(0);
  return result.stdout;
};

const membershipsOf = (user: string) =>
  sql(
    COPY,
    `SELECT t."name", m."role", m."isOwner" FROM "Membership" m
     JOIN "Tenant" t ON t."id" = m."tenantId" JOIN "User" u ON u."id" = m."userId"
     WHERE u."email" = '${emailOf(user)}' ORDER BY 1`,
  ).split('\n');

describe('Access of an older version e2e', () => {
  const signInAll = async () => {
    const results: Record<string, string> = {};
    for (const user of Object.keys(USERS)) {
      results[user] = await olderVersion.signIn(user);
    }
    return results;
  };

  beforeAll(async () => {
    dropDatabase(VALID);
    await withAppOn(VALID, async ({ app }) => {
      const prisma = app.get(PrismaService);
      const ids = {} as Record<Company, number>;

      for (const name of ['open', 'closed', 'strict', 'recent'] as const) {
        const { id } = await prisma.tenant.create({
          data: {
            name,
            closedAt: name === 'closed' ? new Date() : null,
            requiresTwoFactor: name === 'strict',
          },
        });
        ids[name] = id;
      }

      for (const [user, account] of Object.entries(USERS)) {
        const { id } = await prisma.user.create({
          data: {
            email: emailOf(user),
            password: await bcrypt.hash(PASSWORD, 4),
            tenantId: ids[account.last],
            memberships: {
              create: Object.entries(account.memberships).map(
                ([company, rights]) => ({
                  ...rights,
                  tenantId: ids[company as Company],
                }),
              ),
            },
            ...(account.hasTwoFactor && {
              twoFactor: { create: { secret: 'x', confirmedAt: new Date() } },
            }),
          },
        });
        await prisma.$executeRaw`
          UPDATE "User" SET "role" = ${account.before ?? 'USER'}::"Role"
          WHERE "id" = ${id}`;
      }
    });
  });

  beforeEach(() => copyDatabase(VALID, COPY));

  afterAll(() => {
    dropDatabase(COPY);
    dropDatabase(VALID);
  });

  it('gets nobody in when it is started without the procedure', async () => {
    expect(new Set(Object.values(await signInAll()))).toEqual(
      new Set(['ERROR']),
    );
    expect(
      (await olderVersion.resetPassword('closed', NEW_PASSWORD)).status,
    ).not.toBe(0);
    expect(
      (await olderVersion.createUser('new', 'ADMIN', 'closed')).status,
    ).not.toBe(0);
  });

  it('only lets in those that it cannot give more rights to', async () => {
    const output = run(OPEN);

    expect(await signInAll()).toEqual({
      owner: 'ADMIN of open',
      demoted: 'USER of open',
      biller: 'USER of open',
      support: 'REFUSED',
      informedSupport: 'USER of open',
      twoFactor: 'REFUSED',
      removed: 'REFUSED',
      closed: 'REFUSED',
      closedAndOpen: 'USER of open',
      strict: 'REFUSED',
      recent: 'ADMIN of recent',
    });
    expect(output).toMatch(/two-factor authentication turned on\s*\|\s*1/);
    expect(output).toMatch(/company that requires two-factor[^|]*\|\s*1/);
    expect(output).not.toContain('@example.com');
  });

  it('does not let a new password get around it', async () => {
    run(OPEN);

    for (const user of [
      'support',
      'twoFactor',
      'removed',
      'closed',
      'strict',
    ]) {
      const { status, stderr } = await olderVersion.resetPassword(
        user,
        NEW_PASSWORD,
      );
      expect(status).not.toBe(0);
      expect(stderr).toContain('older version: this account cannot sign in');
      expect(await olderVersion.signIn(user, NEW_PASSWORD)).toBe('REFUSED');
    }

    // Again: nothing more is given.
    run(OPEN);
    expect(await olderVersion.signIn('strict')).toBe('REFUSED');
  });

  it('keeps what it changes, once the current version is back', async () => {
    run(OPEN);
    const owner = `SELECT "tokenVersion" FROM "User" WHERE "email" = '${emailOf('owner')}'`;
    const version = Number(sql(COPY, owner));

    expect(
      (await olderVersion.resetPassword('owner', NEW_PASSWORD)).status,
    ).toBe(0);
    expect(await olderVersion.signIn('owner', NEW_PASSWORD)).toBe(
      'ADMIN of open',
    );
    expect(olderVersion.updateRole('demoted', 'ADMIN').status).toBe(0);
    expect(olderVersion.updateRole('twoFactor', 'USER').status).toBe(0);
    expect(olderVersion.updateRole('removed', 'ADMIN').status).toBe(0);
    expect(
      (await olderVersion.createUser('colleague', 'USER', 'open')).status,
    ).toBe(0);
    sql(COPY, `INSERT INTO "Tenant" ("name") VALUES ('signup')`);
    expect(
      (await olderVersion.createUser('signup', 'ADMIN', 'signup')).status,
    ).toBe(0);
    expect(olderVersion.deleteMember('biller').status).toBe(0);
    // It does not know that a company has an owner, nor that a user has several.
    expect(olderVersion.updateRole('owner', 'USER').status).not.toBe(0);
    expect(olderVersion.deleteMember('owner').status).not.toBe(0);
    expect(olderVersion.deleteMember('closedAndOpen').status).not.toBe(0);

    run(CLOSE);

    expect(await olderVersion.signIn('owner', NEW_PASSWORD)).toBe('ERROR');
    expect(membershipsOf('demoted')).toEqual(['open|ADMIN|f']);
    expect(membershipsOf('twoFactor')).toEqual(['open|USER|f']);
    expect(membershipsOf('removed')).toEqual(['']);
    expect(membershipsOf('colleague')).toEqual(['open|USER|f']);
    expect(membershipsOf('signup')).toEqual(['signup|ADMIN|t']);
    expect(membershipsOf('closedAndOpen')).toEqual([
      'closed|ADMIN|f',
      'open|ACCOUNTANT|f',
    ]);
    // The sessions opened before the new password end.
    expect(Number(sql(COPY, owner))).toBe(version + 1);

    await withAppOn(COPY, async ({ server }) => {
      const signIn = (user: string, password = PASSWORD) =>
        request(server)
          .post('/auth/login')
          .send({ email: emailOf(user), password });

      await signIn('owner', NEW_PASSWORD).expect(201);
      await signIn('owner').expect(401);
      await signIn('colleague').expect(201);
      await signIn('signup').expect(201);
      await signIn('strict').expect(201);
      await signIn('closed').expect(403);
      const res = await signIn('twoFactor').expect(201);
      expect(res.body).not.toHaveProperty('accessToken');
    });
  });

  it('keeps it shut to those that the current version changes meanwhile', async () => {
    run(OPEN);

    await withAppOn(COPY, async ({ app }) => {
      await app.get(PrismaService).user.update({
        where: { email: emailOf('owner') },
        data: { password: await bcrypt.hash(NEW_PASSWORD, 4) },
      });
    });

    expect(await olderVersion.signIn('owner')).toBe('REFUSED');
    expect(await olderVersion.signIn('owner', NEW_PASSWORD)).toBe('REFUSED');
  });

  it('is reported before a deploy, until it is shut', () => {
    const check = () => psql(COPY, '-f', 'prisma/checks/production-check.sql');
    const finding = 'an older version can still sign users in';
    // Made on purpose above: these are not what is tested here.
    sql(COPY, `DELETE FROM "User" WHERE "email" = '${emailOf('removed')}'`);
    sql(
      COPY,
      `DELETE FROM "Tenant" WHERE "id" NOT IN (SELECT "tenantId" FROM "User")`,
    );

    run(OPEN);
    expect(check()).toMatchObject({
      status: 3,
      stdout: expect.stringContaining(finding) as string,
    });

    run(CLOSE);
    run(CLOSE);
    expect(check().status).toBe(0);
  });

  it('does not accept a session opened by the current version', async () => {
    await withAppOn(COPY, async ({ server }) => {
      const res = await request(server)
        .post('/auth/login')
        .send({ email: emailOf('owner'), password: PASSWORD })
        .expect(201);
      const { accessToken } = res.body as { accessToken: string };
      // How that version reads a token.
      const older = new JwtService({
        secret: process.env.JWT_SECRET?.trim() || 'dev-secret',
      });

      expect(() => older.verify<object>(accessToken)).toThrow(
        'invalid signature',
      );
      await request(server)
        .get('/customers')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
    });
  });
});
