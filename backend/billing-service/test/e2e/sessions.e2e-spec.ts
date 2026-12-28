import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Server } from 'http';

import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import {
  PASSWORD,
  SignedIn,
  sessionCookie,
  signUp,
  uniqueEmail,
} from '../utils/e2e-signup';
import { TERMS_VERSION } from '../../src/terms/terms';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('Sessions e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  const refresh = (cookie: string) =>
    request(server).post('/auth/refresh').set('Cookie', cookie);
  const read = (accessToken: string) =>
    request(server)
      .get('/account')
      .set('Authorization', `Bearer ${accessToken}`);
  const accessTokenOf = (res: request.Response) =>
    (res.body as { accessToken: string }).accessToken;

  async function signIn(email: string): Promise<SignedIn> {
    const res = await request(server)
      .post('/auth/login')
      .set('User-Agent', 'Test browser')
      .send({ email, password: PASSWORD })
      .expect(201);

    return {
      email,
      accessToken: accessTokenOf(res),
      cookie: sessionCookie(res),
    };
  }

  async function changeSession(email: string, data: Record<string, unknown>) {
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.userSession.updateMany({ where: { userId: user.id }, data });
  }

  it('gives a cookie that scripts and other sites cannot use', async () => {
    const res = await request(server)
      .post('/auth/signup')
      .send({
        companyName: 'Acme',
        email: uniqueEmail('cookie'),
        password: PASSWORD,
        acceptedTerms: TERMS_VERSION,
      })
      .expect(201);
    const [cookie] = res.headers['set-cookie'] as unknown as string[];

    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    expect(JSON.stringify(res.body)).not.toContain(cookie.split(/[=;]/)[1]);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('refuses the cookie over HTTP and on other hosts in production', async () => {
    const { NODE_ENV } = process.env;
    process.env.NODE_ENV = 'production';

    try {
      const { email } = await signUp(server);
      const res = await request(server)
        .post('/auth/login')
        .send({ email, password: PASSWORD });
      const [cookie] = res.headers['set-cookie'] as unknown as string[];

      expect(cookie).toMatch(/^__Host-/);
      expect(cookie).toContain('Secure');
      expect(cookie).not.toContain('Domain');
    } finally {
      process.env.NODE_ENV = NODE_ENV;
    }
  });

  it('stores no usable token', async () => {
    const { email, cookie } = await signUp(server);
    const sessions = await prisma.userSession.findMany({
      where: { user: { email } },
    });

    expect(sessions).toHaveLength(1);
    expect(JSON.stringify(sessions)).not.toContain(cookie.split('=')[1]);
  });

  it('exchanges the cookie for a new access token and a new cookie', async () => {
    const session = await signUp(server);
    const res = await refresh(session.cookie).expect(200);

    expect(sessionCookie(res)).not.toBe(session.cookie);
    await read(accessTokenOf(res)).expect(200);
    await refresh(sessionCookie(res)).expect(200);
  });

  it('refuses a refresh without a cookie, or with an unknown one', async () => {
    await request(server).post('/auth/refresh').expect(401);
    await refresh(`revenueops-session=${'a'.repeat(64)}`).expect(401);
  });

  it('refuses a request from another site', async () => {
    const { cookie } = await signUp(server);

    await refresh(cookie).set('Origin', 'https://evil.example').expect(403);
    await request(server)
      .post('/auth/logout')
      .set('Cookie', cookie)
      .set('Origin', 'https://evil.example')
      .expect(403);
    await refresh(cookie).set('Origin', 'http://localhost:3001').expect(200);
  });

  it('gives the same cookie to tabs that refresh at the same time', async () => {
    const { cookie } = await signUp(server);
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => refresh(cookie).expect(200)),
    );
    const cookies = new Set(responses.map(sessionCookie));

    expect(cookies.size).toBe(1);
    await refresh([...cookies][0]).expect(200);
  });

  it('ends the session when an old cookie is used again', async () => {
    const { email, cookie } = await signUp(server);
    const res = await refresh(cookie).expect(200);
    await changeSession(email, { refreshedAt: new Date(Date.now() - 60_000) });

    await refresh(cookie).expect(401);

    // Whoever holds the new one is signed out as well.
    await refresh(sessionCookie(res)).expect(401);
    await read(accessTokenOf(res)).expect(401);
  });

  it('ends an unused session, and never extends one beyond 30 days', async () => {
    const idle = await signUp(server);
    await changeSession(idle.email, { expiresAt: new Date(Date.now() - 1) });
    await refresh(idle.cookie).expect(401);
    await read(idle.accessToken).expect(401);

    const old = await signUp(server);
    await changeSession(old.email, {
      createdAt: new Date(Date.now() - 29 * DAY_MS),
    });
    await refresh(old.cookie).expect(200);
    const session = await prisma.userSession.findFirstOrThrow({
      where: { user: { email: old.email } },
    });
    expect(session.expiresAt.getTime()).toBeLessThanOrEqual(
      Date.now() + DAY_MS,
    );
  });

  it('signs out one browser only, at once', async () => {
    const first = await signUp(server);
    const second = await signIn(first.email);

    await request(server)
      .post('/auth/logout')
      .set('Cookie', first.cookie)
      .expect(204);

    await read(first.accessToken).expect(401);
    await refresh(first.cookie).expect(401);
    await read(second.accessToken).expect(200);
  });

  it('closes the previous session of a browser that signs in again', async () => {
    const first = await signUp(server);
    await request(server)
      .post('/auth/login')
      .set('Cookie', first.cookie)
      .send({ email: first.email, password: PASSWORD })
      .expect(201);

    await read(first.accessToken).expect(401);
  });

  it('signs out without a session', async () => {
    await request(server).post('/auth/logout').expect(204);
  });

  it('lists the sessions, and closes another one', async () => {
    const first = await signUp(server);
    const second = await signIn(first.email);
    const authorization = `Bearer ${first.accessToken}`;
    const res = await request(server)
      .get('/account/sessions')
      .set('Authorization', authorization)
      .expect(200);
    const sessions = res.body as {
      id: number;
      userAgent: string | null;
      isCurrent: boolean;
    }[];

    expect(sessions).toHaveLength(2);
    expect(JSON.stringify(sessions)).not.toMatch(/token/i);
    const other = sessions.find(({ isCurrent }) => !isCurrent);
    expect(other?.userAgent).toBe('Test browser');

    await request(server)
      .delete(`/account/sessions/${other?.id}`)
      .set('Authorization', authorization)
      .expect(204);
    await read(second.accessToken).expect(401);
    await read(first.accessToken).expect(200);
  });

  it('cannot close the session of somebody else', async () => {
    const victim = await signUp(server);
    const attacker = await signUp(server);
    const { id } = await prisma.userSession.findFirstOrThrow({
      where: { user: { email: victim.email } },
    });

    await request(server)
      .delete(`/account/sessions/${id}`)
      .set('Authorization', `Bearer ${attacker.accessToken}`)
      .expect(404);
    await read(victim.accessToken).expect(200);
  });

  it('closes all the other sessions', async () => {
    const first = await signUp(server);
    const others = [await signIn(first.email), await signIn(first.email)];

    await request(server)
      .delete('/account/sessions/others')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .expect(204);

    for (const other of others) {
      await refresh(other.cookie).expect(401);
    }
    await refresh(first.cookie).expect(200);
  });

  it('cannot renew a session opened with a password that has changed', async () => {
    const { email, cookie } = await signUp(server);
    // What a login that overlaps the change of the password leaves behind.
    await prisma.user.update({
      where: { email },
      data: { tokenVersion: { increment: 1 } },
    });

    await refresh(cookie).expect(401);
  });

  it('ends the sessions of a removed member', async () => {
    const { email, cookie, accessToken } = await signUp(server);
    await prisma.user.delete({ where: { email } });

    await refresh(cookie).expect(401);
    await read(accessToken).expect(401);
  });
});
