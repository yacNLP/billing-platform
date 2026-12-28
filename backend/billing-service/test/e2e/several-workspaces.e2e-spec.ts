import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Server } from 'http';

import { PrismaService } from '../../src/prisma.service';
import { TERMS_VERSION } from '../../src/terms/terms';
import { createE2eApp } from '../utils/e2e-app';
import { PASSWORD, TestWorkspace } from '../utils/e2e-billing';
import { E2EClient } from '../utils/e2e-client';
import { Mailbox } from '../utils/e2e-mailbox';
import { tenantIdOf } from '../utils/e2e-platform';
import {
  sessionCookie,
  uniqueEmail,
  verifyWithoutEmail,
} from '../utils/e2e-signup';

type Listed = {
  id: number;
  role: string;
  isOwner: boolean;
  isCurrent: boolean;
};

describe('One account in several workspaces e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let mailbox: Mailbox;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
    mailbox = new Mailbox(app);
    process.env.EMAIL_MODE = 'file';
  });

  afterAll(async () => {
    delete process.env.EMAIL_MODE;
    await app.close();
  });

  async function create() {
    const workspace = await TestWorkspace.create(server);
    await verifyWithoutEmail(prisma, workspace.email);

    return {
      admin: workspace.admin,
      email: workspace.email,
      tenantId: await tenantIdOf(prisma, workspace.email),
      workspace,
    };
  }

  type Company = Awaited<ReturnType<typeof create>>;

  async function invite(
    { admin }: Company,
    email: string,
    rights: Record<string, unknown> = { role: 'ACCOUNTANT' },
  ): Promise<string> {
    await admin.post('/team/invitations', { email, ...rights }).expect(201);

    return mailbox.linkToken(email, 'accept-invitation');
  }

  const join = (client: E2EClient, token: string) =>
    client.post('/account/invitations/accept', { token });

  function use(client: E2EClient, res: request.Response): void {
    client.useToken((res.body as { accessToken: string }).accessToken);
  }

  async function open(client: E2EClient, tenantId: number): Promise<void> {
    use(
      client,
      await client.post(`/account/workspaces/${tenantId}/open`).expect(200),
    );
  }

  const list = async (client: E2EClient) =>
    (await client.get('/account/workspaces').expect(200)).body as Listed[];

  /** An accountant of the second company, who owns the first one. */
  async function setUp() {
    const home = await create();
    const other = await create();
    const token = await invite(other, home.email);
    use(home.admin, await join(home.admin, token).expect(200));

    return { home, other, person: home.admin };
  }

  it('lets an existing account join, with the rights of the invitation', async () => {
    const { home, other, person } = await setUp();
    expect((await person.get('/account').expect(200)).body).toMatchObject({
      role: 'ACCOUNTANT',
      permissions: ['reports.read', 'accounting.manage', 'data.export'],
      isOwner: false,
      workspace: { id: other.tenantId },
    });
    expect(
      (await list(person)).map(({ id, isCurrent, isOwner, role }) => ({
        id,
        isCurrent,
        isOwner,
        role,
      })),
    ).toEqual(
      expect.arrayContaining([
        { id: home.tenantId, isCurrent: false, isOwner: true, role: 'ADMIN' },
        {
          id: other.tenantId,
          isCurrent: true,
          isOwner: false,
          role: 'ACCOUNTANT',
        },
      ]),
    );
    await person.get('/accounting/settings').expect(200);
    await person.post('/customers', { name: 'X' }).expect(403);
    await person.get('/team/members').expect(403);
  });

  it('never mixes the data of two workspaces', async () => {
    const { home, other, person } = await setUp();
    const otherCustomer = await other.workspace.customer();
    await person.get(`/customers/${otherCustomer}`).expect(200);
    await open(person, home.tenantId);
    await person.get(`/customers/${otherCustomer}`).expect(404);
    const { id } = (
      await person
        .post('/customers', { name: 'Mine', email: uniqueEmail('mine') })
        .expect(201)
    ).body as { id: number };
    await other.admin.get(`/customers/${id}`).expect(404);
    // The role of one gives nothing in the other.
    await person.get('/team/members').expect(200);
  });

  it('refuses the token of the previous workspace after a switch', async () => {
    const { home, person } = await setUp();
    const previous = new E2EClient(server);
    const res = await person
      .post(`/account/workspaces/${home.tenantId}/open`)
      .expect(200);
    previous.useToken(
      (person as unknown as { accessToken: string }).accessToken,
    );
    await previous.get('/account').expect(401);
    use(person, res);
    await person.get('/account').expect(200);
  });

  it('keeps the workspace after a refresh, and at the next sign in', async () => {
    const { home, other } = await setUp();
    const signIn = await request(server)
      .post('/auth/login')
      .send({ email: home.email, password: PASSWORD })
      .expect(201);
    const client = new E2EClient(server);
    use(client, signIn);
    expect((await list(client)).find((each) => each.isCurrent)?.id).toBe(
      other.tenantId,
    );
    await open(client, home.tenantId);
    use(
      client,
      await request(server)
        .post('/auth/refresh')
        .set('Cookie', sessionCookie(signIn))
        .expect(200),
    );
    expect((await list(client)).find((each) => each.isCurrent)?.id).toBe(
      home.tenantId,
    );
  });

  it('opens only the workspaces of the user', async () => {
    const { person } = await setUp();
    const stranger = await create();
    await person
      .post(`/account/workspaces/${stranger.tenantId}/open`)
      .expect(404);
  });

  it('gives an invitation only to its address, once', async () => {
    const [company, guest, thief] = [
      await create(),
      await create(),
      await create(),
    ];
    const token = await invite(company, guest.email);
    const preview = await request(server)
      .post('/auth/invitations/preview')
      .send({ token })
      .expect(200);
    expect(preview.body).toMatchObject({ hasAccount: true });

    await join(thief.admin, token).expect(403);
    // Without signing in, nobody takes the account nor changes its password.
    await request(server)
      .post('/auth/invitations/accept')
      .send({ token, name: 'Ana', password: 'another-password' })
      .expect(409);
    const answers = await Promise.all(
      [1, 2, 3].map(() => join(guest.admin, token)),
    );
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(1);
    expect(
      await prisma.membership.count({ where: { tenantId: company.tenantId } }),
    ).toBe(2);
    await company.admin
      .post('/team/invitations', { email: guest.email, role: 'USER' })
      .expect(409);
  });

  it('removes a person from one workspace only', async () => {
    const { home, other, person } = await setUp();
    const { id } = (await person.get('/account').expect(200)).body as {
      id: number;
    };
    await other.admin.delete(`/team/members/${id}`).expect(204);
    await person.get('/account').expect(401);

    const again = await home.workspace.loginAs(home.email);
    expect((await list(again)).map((each) => each.id)).toEqual([home.tenantId]);
    await again.get('/customers').expect(200);
  });

  it('closes a workspace without ending the others', async () => {
    const { home, other, person } = await setUp();
    const elsewhere = await home.workspace.loginAs(home.email);
    await open(elsewhere, home.tenantId);
    const { companyName } = (
      await other.admin.get('/tenant-settings').expect(200)
    ).body as { companyName: string };
    await other.admin
      .post('/workspace/close', { companyName, currentPassword: PASSWORD })
      .expect(204);

    await person.get('/account').expect(401);
    await elsewhere.get('/customers').expect(200);
    expect((await list(elsewhere)).map(({ id }) => id)).toEqual([
      home.tenantId,
    ]);
    await elsewhere
      .post(`/account/workspaces/${other.tenantId}/open`)
      .expect(403);
    // The account signs in to what is left.
    await home.workspace.loginAs(home.email);
  });

  it('creates another company, which its author owns', async () => {
    const { admin, email, tenantId } = await create();
    await prisma.user.update({
      where: { email },
      data: { emailVerifiedAt: null },
    });
    const body = {
      companyName: 'Second',
      defaultCurrency: 'usd',
      acceptedTerms: TERMS_VERSION,
    };
    await admin.post('/account/workspaces', body).expect(403);
    await verifyWithoutEmail(prisma, email);
    use(admin, await admin.post('/account/workspaces', body).expect(201));

    const account = (await admin.get('/account').expect(200)).body as {
      workspace: { id: number };
    };
    expect(account).toMatchObject({
      isOwner: true,
      workspace: { name: 'Second' },
    });
    expect(account.workspace.id).not.toBe(tenantId);
    expect(
      (await admin.get('/tenant-settings').expect(200)).body,
    ).toMatchObject({ defaultCurrency: 'USD', billingEmail: email });
    expect((await admin.get('/customers').expect(200)).body).toMatchObject({
      total: 0,
    });
  });

  it('writes who did what, even once the account is deleted', async () => {
    const company = await create();
    const member = await company.workspace.addMember('SUPPORT', [
      'invoices.manage',
      'customers.manage',
    ]);
    const client = await company.workspace.loginAs(member.email);
    await client
      .post('/customers', { name: 'X', email: uniqueEmail('x') })
      .expect(201);
    await company.admin
      .patch(`/team/members/${member.id}/role`, { role: 'USER' })
      .expect(200);
    await client
      .post('/customers', { name: 'Y', email: uniqueEmail('y') })
      .expect(403);
    await company.admin.delete(`/team/members/${member.id}`).expect(204);

    const logs = async (query: string) =>
      (await company.admin.get(`/audit-logs?${query}`).expect(200)).body as {
        data: { action: string; actor: unknown; metadata: unknown }[];
      };
    const { data } = await logs(`actor=${member.email}`);
    expect(data.map(({ action }) => action)).toEqual([
      'customer.created',
      'auth.signed_in',
    ]);
    expect(data[0].actor).toEqual({ name: null, email: member.email });
    const [change] = (await logs('action=team.member_role_updated')).data;
    expect(change).toMatchObject({
      actor: { email: company.email },
      metadata: {
        fromRole: 'SUPPORT',
        toRole: 'USER',
        // What the role gave already was not added.
        fromPermissions: ['invoices.manage'],
        toPermissions: [],
      },
    });
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    expect((await logs(`from=${tomorrow}`)).data).toEqual([]);
    expect((await logs(`to=${tomorrow}`)).data.length).toBeGreaterThan(3);
  });

  it('gives only the permissions that can be added', async () => {
    const company = await create();
    const add = (role: string, extraPermissions: string[]) =>
      company.admin.post('/team/members', {
        email: uniqueEmail('member'),
        password: PASSWORD,
        role,
        extraPermissions,
      });
    await add('USER', ['team.manage']).expect(400);
    await add('USER', ['settings.manage']).expect(400);
    await add('USER', ['unknown']).expect(400);
    await add('OWNER', []).expect(400);
    const { id, email } = await company.workspace.addMember('USER', [
      'audit.read',
    ]);
    const client = await company.workspace.loginAs(email);
    await client.get('/audit-logs').expect(200);

    // Even written in the database, it does not open the team.
    await prisma.membership.updateMany({
      where: { userId: id },
      data: { extraPermissions: ['team.manage', 'audit.read'] },
    });
    await client.get('/team/members').expect(403);
    await client.get('/audit-logs').expect(200);
  });
});
