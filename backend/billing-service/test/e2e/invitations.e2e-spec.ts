import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Server } from 'http';

import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { TestWorkspace } from '../utils/e2e-billing';
import { Mailbox } from '../utils/e2e-mailbox';
import {
  PASSWORD,
  sessionCookie,
  signUp,
  uniqueEmail,
  verifyWithoutEmail,
} from '../utils/e2e-signup';
import { waitFor } from '../utils/e2e-wait';

type Invitation = { id: number; email: string; isExpired: boolean };

describe('Team invitations e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let mailbox: Mailbox;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
    mailbox = new Mailbox(app);
    // The mailbox receives them: no file is written.
    process.env.EMAIL_MODE = 'file';
    workspace = await TestWorkspace.create(server);
    await verifyWithoutEmail(prisma, workspace.email);
  });

  afterAll(async () => {
    await app.close();
  });

  async function invite(email: string, role = 'USER'): Promise<Invitation> {
    const res = await workspace.admin
      .post('/team/invitations', { email, role })
      .expect(201);

    return res.body as Invitation;
  }

  async function pending(): Promise<Invitation[]> {
    const res = await workspace.admin.get('/team/invitations').expect(200);
    return res.body as Invitation[];
  }

  const preview = (token: string) =>
    request(server).post('/auth/invitations/preview').send({ token });
  const accept = (token: string, body: Record<string, unknown> = {}) =>
    request(server)
      .post('/auth/invitations/accept')
      .send({ token, name: 'Ana', password: PASSWORD, ...body });

  it('lets the person choose their password and signs them in', async () => {
    const email = uniqueEmail('guest');
    await invite(email.toUpperCase());
    const token = await mailbox.linkToken(email, 'accept-invitation');

    const seen = await preview(token).expect(200);
    expect(seen.body).toMatchObject({ email, role: 'USER' });

    const res = await accept(token).expect(201);
    expect(sessionCookie(res)).not.toBe('');
    const { accessToken } = res.body as { accessToken: string };
    const account = await request(server)
      .get('/account')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(account.body).toMatchObject({
      email,
      name: 'Ana',
      role: 'USER',
      isEmailVerified: true,
    });

    expect((await pending()).map((each) => each.email)).not.toContain(email);
    await accept(token).expect(400);
  });

  it('creates one account for simultaneous acceptances', async () => {
    const email = uniqueEmail('twice');
    await invite(email);
    const token = await mailbox.linkToken(email, 'accept-invitation');
    const responses = await Promise.all([
      accept(token),
      accept(token),
      accept(token),
    ]);

    expect(responses.filter(({ status }) => status === 201)).toHaveLength(1);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });

  it('cannot give another role, address or workspace than the invitation', async () => {
    const email = uniqueEmail('rights');
    await invite(email);
    const token = await mailbox.linkToken(email, 'accept-invitation');

    for (const body of [
      { role: 'ADMIN' },
      { email: 'x@example.com' },
      { tenantId: 1 },
      { password: 'short' },
      { name: ' ' },
    ]) {
      await accept(token, body).expect(400);
    }
  });

  it('refuses a revoked or expired invitation', async () => {
    const revoked = uniqueEmail('revoked');
    const { id } = await invite(revoked);
    const revokedToken = await mailbox.linkToken(revoked, 'accept-invitation');
    await workspace.admin.delete(`/team/invitations/${id}`).expect(204);
    await workspace.admin.delete(`/team/invitations/${id}`).expect(404);
    await accept(revokedToken).expect(400);

    const expired = uniqueEmail('expired');
    const invitation = await invite(expired);
    const token = await mailbox.linkToken(expired, 'accept-invitation');
    await prisma.invitation.update({
      where: { id: invitation.id },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    await preview(token).expect(400);
    await accept(token).expect(400);
    const listed = (await pending()).find(({ email }) => email === expired);
    expect(listed?.isExpired).toBe(true);
  });

  it('sends it again once a minute, with a new link', async () => {
    const email = uniqueEmail('again');
    const { id } = await invite(email);
    const first = await mailbox.linkToken(email, 'accept-invitation');
    const resend = () => workspace.admin.post(`/team/invitations/${id}/resend`);

    await resend().expect(429);
    await prisma.invitation.update({
      where: { id },
      data: { sentAt: new Date(Date.now() - 61_000) },
    });
    await resend().expect(200);

    await preview(first).expect(400);
    await waitFor(() =>
      expect(mailbox.to(email).length).toBeGreaterThanOrEqual(2),
    );
    const second = await mailbox.linkToken(email, 'accept-invitation');
    await preview(second).expect(200);
  });

  it('refuses a person who is in the team, or already invited', async () => {
    // An account elsewhere can join: see several-workspaces.e2e-spec.ts.
    const { email } = await workspace.addMember('USER');
    await workspace.admin
      .post('/team/invitations', { email, role: 'USER' })
      .expect(409);

    const guest = uniqueEmail('guest');
    await invite(guest);
    await workspace.admin
      .post('/team/invitations', { email: guest, role: 'USER' })
      .expect(409);
  });

  it('answers 409 when the person signed up in the meantime', async () => {
    const email = uniqueEmail('meanwhile');
    await invite(email);
    const token = await mailbox.linkToken(email, 'accept-invitation');
    await signUp(server, { email });

    await accept(token).expect(409);
  });

  it('limits the number of pending invitations, even all at once', async () => {
    const other = await TestWorkspace.create(server);
    await verifyWithoutEmail(prisma, other.email);
    const { tenantId } = await prisma.user.findUniqueOrThrow({
      where: { email: other.email },
    });
    await prisma.invitation.createMany({
      data: Array.from({ length: 49 }, (_, index) => ({
        tenantId,
        email: `${index}_${other.email}`,
        role: 'USER' as const,
        tokenHash: `${tenantId}-${index}`,
        expiresAt: new Date(Date.now() + 60_000),
      })),
    });
    const responses = await Promise.all(
      [1, 2, 3].map((index) =>
        other.admin.post('/team/invitations', {
          email: `last${index}_${other.email}`,
          role: 'USER',
        }),
      ),
    );

    expect(responses.map(({ status }) => status).sort()).toEqual([
      201, 409, 409,
    ]);
  });

  it('gives the link to the admin when the server sends no email', async () => {
    const withEmails = await workspace.admin
      .post('/team/invitations', { email: uniqueEmail('mail'), role: 'USER' })
      .expect(201);
    expect(withEmails.body).toMatchObject({ link: null });

    process.env.EMAIL_MODE = 'noop';

    try {
      const email = uniqueEmail('link');
      const res = await workspace.admin
        .post('/team/invitations', { email, role: 'USER' })
        .expect(201);
      const { link } = res.body as { link: string };
      await accept(link.split('token=')[1]).expect(201);

      // The link proves nothing about the address.
      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      expect(user.emailVerifiedAt).toBeNull();
    } finally {
      process.env.EMAIL_MODE = 'file';
    }
  });

  it('is reserved to the admins', async () => {
    const { email } = await workspace.addMember('USER');
    const member = await workspace.loginAs(email);

    await member.get('/team/invitations').expect(403);
    await member
      .post('/team/invitations', { email: uniqueEmail('x'), role: 'ADMIN' })
      .expect(403);
  });

  it('never stores or returns the token', async () => {
    const email = uniqueEmail('secret');
    const invitation = await invite(email);
    const token = await mailbox.linkToken(email, 'accept-invitation');
    const stored = await prisma.invitation.findUniqueOrThrow({
      where: { id: invitation.id },
    });
    const logs = await prisma.auditLog.findMany({
      where: { tenantId: stored.tenantId },
    });

    expect(JSON.stringify([invitation, stored, logs])).not.toContain(token);
    expect(JSON.stringify(invitation)).not.toMatch(/token/i);
  });
});
