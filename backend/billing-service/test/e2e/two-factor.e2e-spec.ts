import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Server } from 'http';

import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { PASSWORD, TestWorkspace } from '../utils/e2e-billing';
import { E2EClient } from '../utils/e2e-client';
import { Mailbox } from '../utils/e2e-mailbox';
import { createStaff } from '../utils/e2e-platform';
import { sessionCookie, verifyWithoutEmail } from '../utils/e2e-signup';
import {
  phoneCode,
  secondFactorToken,
  turnOnTwoFactor,
  TWO_FACTOR_KEY,
} from '../utils/e2e-two-factor';
import { waitFor } from '../utils/e2e-wait';

const TURN_ON = 'Turn on two-factor authentication in your account first';

describe('Two-factor authentication e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let mailbox: Mailbox;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
    mailbox = new Mailbox(app);
  });

  beforeEach(() => {
    process.env.EMAIL_MODE = 'file';
    process.env.TWO_FACTOR_SECRET_KEY = TWO_FACTOR_KEY;
  });

  afterEach(() => {
    delete process.env.EMAIL_MODE;
    delete process.env.TWO_FACTOR_SECRET_KEY;
  });

  afterAll(() => app.close());

  async function create(): Promise<TestWorkspace> {
    const workspace = await TestWorkspace.create(server);
    await verifyWithoutEmail(prisma, workspace.email);

    return workspace;
  }

  const giveCode = (token: string, code: string) =>
    request(server)
      .post('/auth/login/second-factor')
      .send({ secondFactorToken: token, code });

  async function signIn(email: string, code: string): Promise<E2EClient> {
    const res = await giveCode(await secondFactorToken(app, email), code);
    expect(res.status).toBe(201);
    expect(sessionCookie(res)).not.toBe('');
    const client = new E2EClient(server);
    client.useToken((res.body as { accessToken: string }).accessToken);

    return client;
  }

  const statusOf = async (client: E2EClient) =>
    (await client.get('/account').expect(200)).body as {
      twoFactor: Record<string, unknown>;
    };

  it('asks for a code once the user gave a first one', async () => {
    const { admin, email } = await create();
    const other = new E2EClient(server);
    await other.login({ email, password: PASSWORD });

    const setup = await admin
      .post('/account/two-factor/setup', { currentPassword: PASSWORD })
      .expect(200);
    const { secret, url } = setup.body as { secret: string; url: string };
    expect(url).toContain(`secret=${secret}`);
    expect(setup.headers['cache-control']).toBe('no-store');
    // Nothing changes before.
    await new E2EClient(server).login({ email, password: PASSWORD });
    await admin
      .post('/account/two-factor/confirm', { code: '000000' })
      .expect(400);
    const confirmed = await admin
      .post('/account/two-factor/confirm', { code: phoneCode(secret, -1) })
      .expect(200);
    const { recoveryCodes } = confirmed.body as { recoveryCodes: string[] };
    expect(new Set(recoveryCodes).size).toBe(10);

    // The other sessions were opened without a code.
    await other.get('/account').expect(401);
    const client = await signIn(email, phoneCode(secret));
    expect((await statusOf(client)).twoFactor).toEqual({
      isAvailable: true,
      isEnabled: true,
      isRequired: false,
      recoveryCodesLeft: 10,
    });
    await waitFor(() =>
      expect(mailbox.to(email).map(({ text }) => text)).toContainEqual(
        expect.stringMatching(/double authentification est maintenant active/),
      ),
    );
  });

  it('protects the set-up with the password and a verified address', async () => {
    const { admin, email } = await create();
    const start = (currentPassword = PASSWORD) =>
      admin.post('/account/two-factor/setup', { currentPassword });
    await start('wrong-password').expect(400);
    await prisma.user.update({
      where: { email },
      data: { emailVerifiedAt: null },
    });
    await start().expect(403);
    await verifyWithoutEmail(prisma, email);
    await admin
      .post('/account/two-factor/confirm', { code: '123456' })
      .expect(409);
    await turnOnTwoFactor(admin);
    // The secret of the phone cannot be replaced nor read again.
    await start().expect(409);
  });

  it('gives no access with the password alone', async () => {
    const { admin, email } = await create();
    const { secret } = await turnOnTwoFactor(admin);
    const token = await secondFactorToken(app, email);
    const client = new E2EClient(server);
    client.useToken(token);
    await client.get('/account').expect(401);

    await giveCode(token, '000000').expect(401);
    await giveCode('x', phoneCode(secret)).expect(401);
    // An access token is not a first step.
    const session = await signIn(email, phoneCode(secret));
    const accessToken = (session as unknown as { accessToken: string })
      .accessToken;
    await giveCode(accessToken, phoneCode(secret, 1)).expect(401);
  });

  it('accepts a code once, even at the same time', async () => {
    const { admin, email } = await create();
    const { recoveryCodes, secret } = await turnOnTwoFactor(admin);
    const token = await secondFactorToken(app, email);

    for (const code of [phoneCode(secret), recoveryCodes[0].toLowerCase()]) {
      const answers = await Promise.all(
        [1, 2, 3].map(() => giveCode(token, code)),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([
        201, 401, 401,
      ]);
    }

    expect(
      await prisma.auditLog.count({
        where: {
          action: 'auth.recovery_code_used',
          metadata: { path: ['email'], equals: email },
        },
      }),
    ).toBe(1);
  });

  it('stops whoever tries codes, and warns the user', async () => {
    const { admin, email } = await create();
    const { recoveryCodes, secret } = await turnOnTwoFactor(admin);
    const token = await secondFactorToken(app, email);
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => giveCode(token, '000000')),
    );
    expect(answers.filter(({ status }) => status === 401).length).toBe(4);
    expect(answers.filter(({ status }) => status === 429).length).toBe(4);
    // Also with a right code, and the session that is open goes on.
    await giveCode(token, phoneCode(secret)).expect(429);
    await giveCode(token, recoveryCodes[0]).expect(429);
    await admin.get('/account').expect(200);
    await waitFor(() =>
      expect(
        mailbox
          .to(email)
          .filter(({ text }) => text?.includes('plusieurs codes incorrects')),
      ).toHaveLength(1),
    );

    await prisma.twoFactor.updateMany({
      where: { user: { email } },
      data: { blockedUntil: new Date(Date.now() - 1) },
    });
    await signIn(email, phoneCode(secret));
  });

  it('refuses the second step after a change of password', async () => {
    const { admin, email } = await create();
    const { secret } = await turnOnTwoFactor(admin);
    const token = await secondFactorToken(app, email);
    await admin
      .post('/account/password', {
        currentPassword: PASSWORD,
        newPassword: 'another-password',
      })
      .expect(200);
    await giveCode(token, phoneCode(secret)).expect(401);
  });

  it('is turned off, and gives new recovery codes, with a code', async () => {
    const { admin, email } = await create();
    const { recoveryCodes, secret } = await turnOnTwoFactor(admin);
    const body = (code: string, currentPassword = PASSWORD) => ({
      code,
      currentPassword,
    });
    const renew = (each: object) =>
      admin.post('/account/two-factor/recovery-codes', each);
    await renew(body(phoneCode(secret), 'wrong-password')).expect(400);
    await renew(body('000000')).expect(400);
    const renewed = await renew(body(phoneCode(secret))).expect(200);
    const [next] = (renewed.body as { recoveryCodes: string[] }).recoveryCodes;

    const disable = (each: object) =>
      admin.post('/account/two-factor/disable', each);
    await disable(body(recoveryCodes[0])).expect(400);
    await disable(body(next)).expect(204);
    await new E2EClient(server).login({ email, password: PASSWORD });
  });

  it('stores nothing that signs in', async () => {
    const { admin, email } = await create();
    const { recoveryCodes, secret } = await turnOnTwoFactor(admin);
    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: {
        auditLogs: true,
        twoFactor: { include: { recoveryCodes: true } },
      },
    });
    const exported = await admin.get('/account/personal-data').expect(200);
    const stored = JSON.stringify([user, exported.body, mailbox.to(email)]);

    for (const each of [secret, ...recoveryCodes]) {
      expect(stored).not.toContain(each);
      expect(stored).not.toContain(each.replaceAll('-', ''));
    }
  });

  it('still asks for a code when the server lost its key', async () => {
    const { admin, email } = await create();
    const { recoveryCodes, secret } = await turnOnTwoFactor(admin);
    delete process.env.TWO_FACTOR_SECRET_KEY;
    const token = await secondFactorToken(app, email);
    await giveCode(token, phoneCode(secret)).expect(401);
    await signIn(email, recoveryCodes[0]);

    const other = await create();
    await other.admin
      .post('/account/two-factor/setup', { currentPassword: PASSWORD })
      .expect(409);
  });

  it('can be asked to every member of a workspace', async () => {
    const workspace = await create();
    const { admin } = workspace;
    const member = await workspace.addMember('USER');
    await verifyWithoutEmail(prisma, member.email);
    const client = await workspace.loginAs(member.email);
    const ask = (requiresTwoFactor: boolean) =>
      admin.put('/workspace/security', { requiresTwoFactor });

    // Whoever asks for it does it first.
    await ask(true).expect(409);
    await turnOnTwoFactor(admin);
    expect((await ask(true).expect(200)).body).toEqual({
      requiresTwoFactor: true,
      membersWithoutTwoFactor: 1,
    });
    await client.put('/workspace/security', {}).expect(403);

    const refused = await client.get('/customers').expect(403);
    expect(refused.body).toMatchObject({ message: TURN_ON });
    expect((await statusOf(client)).twoFactor).toMatchObject({
      isRequired: true,
    });
    await turnOnTwoFactor(client);
    await client.get('/customers').expect(200);

    await ask(false).expect(200);
    await ask(false).expect(200);
    const logs = await admin
      .get('/audit-logs?action=workspace.security_updated')
      .expect(200);
    expect((logs.body as { total: number }).total).toBe(2);
  });

  it('is asked to the staff before the internal administration', async () => {
    const { client, workspace } = await createStaff(server, prisma);
    await verifyWithoutEmail(prisma, workspace.email);
    const refused = await client.get('/platform/workspaces').expect(403);
    expect(refused.body).toMatchObject({ message: TURN_ON });
    await turnOnTwoFactor(client);
    await client.get('/platform/workspaces').expect(200);
  });
});
