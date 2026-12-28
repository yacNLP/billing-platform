import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Server } from 'http';

import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { loginAsUser } from '../utils/e2e-auth';
import { TestWorkspace } from '../utils/e2e-billing';
import { E2EClient } from '../utils/e2e-client';
import { Mailbox } from '../utils/e2e-mailbox';
import {
  PASSWORD,
  SignedIn,
  signUp,
  uniqueEmail,
  verifyWithoutEmail,
} from '../utils/e2e-signup';
import { waitFor } from '../utils/e2e-wait';

const NEW_PASSWORD = 'newPassword456';

describe('Account e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let mailbox: Mailbox;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
    mailbox = new Mailbox(app);
    // The mailbox receives them: no file is written.
    process.env.EMAIL_MODE = 'file';
  });

  afterAll(async () => {
    await app.close();
  });

  const call = (
    { accessToken }: Pick<SignedIn, 'accessToken'>,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
  ) =>
    request(server)[method](path).set('Authorization', `Bearer ${accessToken}`);
  const signIn = (email: string, password: string) =>
    request(server).post('/auth/login').send({ email, password });
  const verify = (token: string) =>
    request(server).post('/auth/verify-email').send({ token });

  /** The delay between two emails has passed. */
  async function ageVerificationTokens(email: string) {
    await prisma.emailVerificationToken.updateMany({
      where: { user: { email } },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
  }

  it('shows and updates the profile, without the password', async () => {
    const user = await signUp(server, { name: 'Zoé', locale: 'en' });
    const res = await call(user, 'get', '/account').expect(200);

    expect(res.body).toMatchObject({
      email: user.email,
      name: 'Zoé',
      locale: 'en',
      role: 'ADMIN',
      isEmailVerified: false,
      pendingEmail: null,
      workspace: { name: 'Acme' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password|token/i);

    const updated = await call(user, 'patch', '/account')
      .send({ name: '  Zoé Martin ', locale: 'fr' })
      .expect(200);
    expect(updated.body).toMatchObject({ name: 'Zoé Martin', locale: 'fr' });
  });

  it('refuses a change of role or workspace through the profile', async () => {
    const user = await signUp(server);

    for (const body of [
      { role: 'USER' },
      { tenantId: 1 },
      { email: 'other@example.com' },
      { emailVerifiedAt: new Date() },
      { name: '   ' },
      { locale: 'de' },
    ]) {
      await call(user, 'patch', '/account').send(body).expect(400);
    }
  });

  it('is available to a read-only member', async () => {
    const client = new E2EClient(server);
    await loginAsUser(client);

    await client.get('/account').expect(200);
    await client.get('/account/sessions').expect(200);
  });

  describe('password', () => {
    it('changes it, keeps this session and ends the others', async () => {
      const user = await signUp(server);
      const other = await signIn(user.email, PASSWORD).expect(201);
      const res = await call(user, 'post', '/account/password')
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
        .expect(200);
      const { accessToken } = res.body as { accessToken: string };

      await call({ accessToken }, 'get', '/account').expect(200);
      await request(server)
        .post('/auth/refresh')
        .set('Cookie', user.cookie)
        .expect(200);
      await call(
        other.body as { accessToken: string },
        'get',
        '/account',
      ).expect(401);
      await signIn(user.email, PASSWORD).expect(401);
      await signIn(user.email, NEW_PASSWORD).expect(201);
      await waitFor(() =>
        expect(
          mailbox
            .to(user.email)
            .some(({ text }) => text?.includes('mot de passe de votre compte')),
        ).toBe(true),
      );
    });

    it('needs the current one', async () => {
      const user = await signUp(server);

      await call(user, 'post', '/account/password')
        .send({ currentPassword: 'wrong-password', newPassword: NEW_PASSWORD })
        .expect(400);
      await signIn(user.email, PASSWORD).expect(201);
    });

    it('cancels the links that an intruder asked for', async () => {
      const user = await signUp(server);
      await verify(await mailbox.linkToken(user.email, 'verify-email')).expect(
        200,
      );
      const intruder = uniqueEmail('intruder');
      await call(user, 'post', '/account/email')
        .send({ email: intruder, currentPassword: PASSWORD })
        .expect(200);
      const token = await mailbox.linkToken(intruder, 'verify-email');

      await call(user, 'post', '/account/password')
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
        .expect(200);

      await verify(token).expect(400);
    });
  });

  describe('email verification', () => {
    it('verifies the address once', async () => {
      const user = await signUp(server);
      const token = await mailbox.linkToken(user.email, 'verify-email');

      await verify(token).expect(200);
      await verify(token).expect(400);
      const res = await call(user, 'get', '/account').expect(200);
      expect(res.body).toMatchObject({ isEmailVerified: true });
    });

    it('refuses an expired or invalid link', async () => {
      const user = await signUp(server);
      const token = await mailbox.linkToken(user.email, 'verify-email');
      await prisma.emailVerificationToken.updateMany({
        where: { user: { email: user.email } },
        data: { expiresAt: new Date(Date.now() - 1) },
      });

      await verify(token).expect(400);
      await verify('a'.repeat(64)).expect(400);
      await verify('nope').expect(400);
    });

    it('sends a new link, once a minute, which replaces the previous one', async () => {
      const user = await signUp(server);
      const first = await mailbox.linkToken(user.email, 'verify-email');
      const resend = () => call(user, 'post', '/account/email/verification');

      await resend().expect(429);
      await ageVerificationTokens(user.email);
      await resend().expect(204);
      await waitFor(() =>
        expect(mailbox.to(user.email).length).toBeGreaterThan(1),
      );
      const second = await mailbox.linkToken(user.email, 'verify-email');

      await verify(first).expect(400);
      await verify(second).expect(200);
      // Nothing more to verify.
      const count = mailbox.to(user.email).length;
      await resend().expect(204);
      expect(mailbox.to(user.email)).toHaveLength(count);
    });

    it('keeps an unverified account from writing to anybody', async () => {
      const workspace = await TestWorkspace.create(server);
      const subscription = await workspace.subscribe(await workspace.plan());
      const [invoice] = await workspace.invoices(subscription.id);
      const invite = () =>
        workspace.admin.post('/team/invitations', {
          email: uniqueEmail('guest'),
          role: 'USER',
        });
      const send = () =>
        workspace.admin.post(`/invoices/${invoice.id}/send-email`);

      await invite().expect(403);
      await send().expect(403);
      await verifyWithoutEmail(prisma, workspace.email);
      await invite().expect(201);
      await send().expect(201);
    });
  });

  describe('email change', () => {
    it('needs the password, then the link sent to the new address', async () => {
      const user = await signUp(server);
      await ageVerificationTokens(user.email);
      const email = uniqueEmail('renamed');
      const change = (currentPassword: string) =>
        call(user, 'post', '/account/email').send({ email, currentPassword });

      await change('wrong-password').expect(400);
      const res = await change(PASSWORD).expect(200);
      expect(res.body).toMatchObject({
        email: user.email,
        pendingEmail: email,
      });
      await signIn(email, PASSWORD).expect(401);

      await verify(await mailbox.linkToken(email, 'verify-email')).expect(200);
      await signIn(user.email, PASSWORD).expect(401);
      await signIn(email, PASSWORD).expect(201);
      // The owner of the previous address learns about it.
      await waitFor(() =>
        expect(
          mailbox
            .to(user.email)
            .some(({ text }) => text?.includes('ne permet plus')),
        ).toBe(true),
      );
    });

    it('refuses an address that is taken, before and after the link', async () => {
      const user = await signUp(server);
      const other = await signUp(server);
      await ageVerificationTokens(user.email);
      const change = (email: string) =>
        call(user, 'post', '/account/email').send({
          email,
          currentPassword: PASSWORD,
        });

      await change(other.email).expect(409);
      await change(user.email).expect(400);

      const email = uniqueEmail('taken');
      await change(email).expect(200);
      const token = await mailbox.linkToken(email, 'verify-email');
      await prisma.user.update({
        where: { email: other.email },
        data: { email },
      });
      await verify(token).expect(409);
      await signIn(user.email, PASSWORD).expect(201);
    });
  });

  it('traces the sensitive changes without any secret', async () => {
    const user = await signUp(server);
    const token = await mailbox.linkToken(user.email, 'verify-email');
    await verify(token).expect(200);
    await call(user, 'post', '/account/password')
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
      .expect(200);
    const logs = await prisma.auditLog.findMany({
      where: { actorUser: { email: user.email } },
      orderBy: { id: 'asc' },
    });

    expect(logs.map(({ action }) => action)).toEqual([
      'workspace.terms_accepted',
      'auth.email_verified',
      'auth.password_changed',
    ]);
    expect(JSON.stringify(logs)).not.toContain(token);
    expect(JSON.stringify(logs)).not.toContain(NEW_PASSWORD);
  });

  it('sends one password email a minute, whatever the number of requests', async () => {
    const user = await signUp(server);
    const forgot = () =>
      request(server)
        .post('/auth/forgot-password')
        .send({ email: user.email })
        .expect(201);

    await forgot();
    await mailbox.linkToken(user.email, 'reset-password');
    await forgot();
    await forgot();

    const { id } = await prisma.user.findUniqueOrThrow({
      where: { email: user.email },
    });
    expect(
      await prisma.passwordResetToken.count({ where: { userId: id } }),
    ).toBe(1);
  });
});
