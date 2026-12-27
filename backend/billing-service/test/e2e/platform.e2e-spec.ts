import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import request from 'supertest';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, PASSWORD, TestWorkspace } from '../utils/e2e-billing';
import { E2EClient } from '../utils/e2e-client';
import {
  createOffer,
  createStaff,
  hideOffers,
  offerBody,
  tenantIdOf,
} from '../utils/e2e-platform';
import { sessionCookie } from '../utils/e2e-signup';

const reason = 'Asked by the customer';

describe('Internal administration e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let staff: E2EClient;
  let staffId: number;
  let staffWorkspace: TestWorkspace;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
    await hideOffers(prisma);
    ({
      client: staff,
      id: staffId,
      workspace: staffWorkspace,
    } = await createStaff(server, prisma));
  });

  afterAll(async () => {
    await hideOffers(prisma);
    await app.close();
  });

  const company = async () => {
    const workspace = await TestWorkspace.create(server);
    return { workspace, id: await tenantIdOf(prisma, workspace.email) };
  };
  const auditOf = async (tenantId: number) =>
    (
      await prisma.auditLog.findMany({
        where: { tenantId, action: { startsWith: 'support.' } },
        orderBy: { id: 'asc' },
      })
    ).map(({ action }) => action);

  describe('offers', () => {
    it('are public only once published, without their Stripe price', async () => {
      const hidden = await createOffer(staff, { isPublic: false });
      const shown = await createOffer(staff, { amount: null });
      const res = await request(server).get('/public/offers').expect(200);
      const offers = res.body as Record<string, unknown>[];

      expect(offers.map(({ id }) => id)).toContain(shown.id);
      expect(offers.map(({ id }) => id)).not.toContain(hidden.id);
      expect(offers[0]).not.toHaveProperty('stripePriceId');
      await staff
        .put(`/platform/offers/${shown.id}`, {
          ...offerBody({ code: shown.code }),
          isPublic: false,
        })
        .expect(200);
      expect(
        (await request(server).get('/public/offers').expect(200)).body,
      ).toEqual([]);
    });

    it('refuses a wrong offer', async () => {
      for (const wrong of [
        { code: 'With Space' },
        { amount: -1 },
        { trialDays: 0 },
        { maxCustomers: 0 },
        { interval: 'DAY' },
        { currency: 'XXX1' },
      ]) {
        await staff.post('/platform/offers', offerBody(wrong)).expect(400);
      }

      const { code } = await createOffer(staff, { isPublic: false });
      await staff.post('/platform/offers', offerBody({ code })).expect(409);
      // This server has no Stripe key.
      await staff
        .post('/platform/offers', offerBody({ stripePriceId: 'price_1' }))
        .expect(404);
    });
  });

  it('is closed to everybody else, at once when the right is taken back', async () => {
    const other = await createStaff(server, prisma);
    await other.client.get('/platform/workspaces').expect(200);
    await prisma.user.update({
      where: { id: other.id },
      data: { isStaff: false },
    });
    await other.client.get('/platform/workspaces').expect(403);
  });

  it('never lets the API make somebody a member of the staff', async () => {
    const { workspace } = await company();
    await workspace.admin.patch('/account', { isStaff: true }).expect(400);
    await workspace.admin
      .post('/team/members', {
        email: 'staff@example.com',
        password: PASSWORD,
        role: 'ADMIN',
        isStaff: true,
      })
      .expect(400);
  });

  it('counts the open companies, and what they pay each month', async () => {
    type Overview = Record<string, number> & {
      monthlyRevenue: { currency: string; amount: number }[];
    };
    const read = async () =>
      (await staff.get('/platform/overview').expect(200)).body as Overview;
    const monthly = await createOffer(staff, {
      amount: 4900,
      currency: 'CHF',
      isPublic: false,
    });
    const yearly = await createOffer(staff, {
      amount: 120000,
      currency: 'CHF',
      interval: 'YEAR',
      isPublic: false,
    });
    const before = await read();
    const plans = [
      { status: 'ACTIVE', offerId: monthly.id, stripeSubscriptionId: 'a' },
      { status: 'PAST_DUE', offerId: yearly.id, stripeSubscriptionId: 'b' },
      // Free: nothing is paid for it.
      { status: 'PILOT', offerId: monthly.id },
      { status: 'TRIALING', trialEndsAt: new Date(Date.now() + 3 * DAY_MS) },
      { status: 'TRIALING', trialEndsAt: new Date(Date.now() + 20 * DAY_MS) },
    ] as const;
    const ids: number[] = [];

    for (const plan of plans) {
      const { id } = await company();
      const data = {
        stripeSubscriptionId: null,
        ...plan,
        ...('stripeSubscriptionId' in plan && {
          stripeSubscriptionId: `sub_overview_${id}`,
        }),
      };
      await prisma.workspacePlan.upsert({
        where: { tenantId: id },
        create: { tenantId: id, ...data },
        update: data,
      });
      ids.push(id);
    }

    const after = await read();
    const more = (key: string) => after[key] - before[key];
    expect({
      companies: more('companies'),
      pilots: more('pilots'),
      trials: more('trials'),
      trialsEnding: more('trialsEnding'),
      paying: more('paying'),
      pastDue: more('pastDue'),
    }).toEqual({
      companies: 5,
      pilots: 1,
      trials: 2,
      trialsEnding: 1,
      paying: 1,
      pastDue: 1,
    });
    expect(after.monthlyRevenue).toContainEqual({
      currency: 'CHF',
      amount: 14900,
    });

    // A closed company pays nothing.
    await prisma.tenant.update({
      where: { id: ids[0] },
      data: { closedAt: new Date() },
    });
    expect((await read()).monthlyRevenue).toContainEqual({
      currency: 'CHF',
      amount: 10000,
    });
    await (
      await company()
    ).workspace.admin
      .get('/platform/overview')
      .expect(403);
  });

  it('finds a company, without showing its customers', async () => {
    const { id, workspace } = await company();
    const customerId = await workspace.customer();
    const customer = await prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    const list = await staff
      .get(
        `/platform/workspaces?status=PILOT&search=${workspace.email.toUpperCase()}`,
      )
      .expect(200);
    const details = await staff.get(`/platform/workspaces/${id}`).expect(200);

    expect(list.body).toMatchObject({
      total: 1,
      data: [
        {
          id,
          owner: { email: workspace.email },
          plan: { status: 'PILOT', isReadOnly: false },
        },
      ],
    });
    expect(details.body).toMatchObject({
      usage: { customers: 1, members: 1 },
      failedJobs: 0,
      supportUntil: null,
    });
    expect(JSON.stringify(details.body)).not.toContain(customer.email);
    await staff.get('/platform/workspaces/999999999').expect(404);
  });

  it('gives a longer trial, with a reason that the company sees', async () => {
    const { id, workspace } = await company();
    const offer = await createOffer(staff, {
      isPublic: false,
      maxCustomers: 1,
    });
    const set = (body: object) =>
      staff.put(`/platform/workspaces/${id}/plan`, { reason, ...body });
    await set({ status: 'TRIALING' }).expect(400);
    await set({
      status: 'TRIALING',
      trialEndsAt: new Date(Date.now() - DAY_MS),
    }).expect(400);
    await set({ status: 'ACTIVE' }).expect(400);
    await set({ status: 'PILOT', reason: '' }).expect(400);
    const trialEndsAt = new Date(Date.now() + 30 * DAY_MS).toISOString();
    await set({
      status: 'TRIALING',
      trialEndsAt,
      offerId: offer.id,
    }).expect(204);

    const plan = await workspace.admin.get('/workspace/plan').expect(200);
    expect(plan.body).toMatchObject({ status: 'TRIALING', trialEndsAt });
    await workspace.customer();
    await workspace.admin
      .post('/customers', { name: 'B', email: 'b@example.com' })
      .expect(409);
    const logs = await workspace.admin
      .get('/audit-logs?action=workspace.plan_changed')
      .expect(200);
    expect(logs.body).toMatchObject({
      data: [{ actorUserId: null, metadata: { by: 'RevenueOps', reason } }],
    });
    const actions = await staff.get('/platform/actions').expect(200);
    expect((actions.body as { data: unknown[] }).data[0]).toMatchObject({
      action: 'workspace.plan_set',
      reason,
      staffUser: { id: staffId },
      tenant: { id },
    });
  });

  it('opens a closed workspace again', async () => {
    const { id, workspace } = await company();
    const settings = await prisma.tenantSettings.findUniqueOrThrow({
      where: { tenantId: id },
    });
    const reopen = () =>
      staff.post(`/platform/workspaces/${id}/reopen`, { reason });
    await reopen().expect(409);
    const customerId = await workspace.customer();
    await workspace.admin
      .post('/workspace/close', {
        companyName: settings.companyName,
        currentPassword: PASSWORD,
      })
      .expect(204);
    await reopen().expect(204);
    const client = await workspace.loginAs(workspace.email);
    await client.get(`/customers/${customerId}`).expect(200);
  });

  describe('support', () => {
    const enter = (id: number) =>
      staff.post(`/platform/workspaces/${id}/support-session`, { reason });
    const grant = (workspace: TestWorkspace, hours = 24) =>
      workspace.admin.post('/workspace/support-access', { hours });

    async function visit() {
      const { id, workspace } = await company();
      const customerId = await workspace.customer();
      await grant(workspace).expect(200);
      const res = await enter(id).expect(200);
      const visitor = new E2EClient(server);
      visitor.useToken((res.body as { accessToken: string }).accessToken);

      return { customerId, id, visitor, workspace };
    }

    async function leave(visitor: E2EClient) {
      const res = await visitor
        .post('/platform/support-session/leave')
        .expect(200);
      staff.useToken((res.body as { accessToken: string }).accessToken);
    }

    it('needs the agreement of the company', async () => {
      const { id, workspace } = await company();
      await enter(id).expect(403);
      await grant(workspace, 1000).expect(400);
      const { email } = await workspace.addMember('USER');
      const member = await workspace.loginAs(email);
      await member.post('/workspace/support-access', { hours: 1 }).expect(403);
      await grant(workspace).expect(200);
      await prisma.supportGrant.updateMany({
        where: { tenantId: id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await enter(id).expect(403);
    });

    it('reads what an admin reads, and changes nothing', async () => {
      const { customerId, id, visitor, workspace } = await visit();
      const account = await visitor.get('/account').expect(200);

      expect(account.body).toMatchObject({
        id: staffId,
        role: 'ADMIN',
        isOwner: false,
        workspace: { id },
      });
      expect(
        (account.body as { supportUntil: string }).supportUntil,
      ).toBeTruthy();
      await visitor.get(`/customers/${customerId}`).expect(200);
      await visitor.get('/team/members').expect(200);

      for (const attempt of [
        visitor.post('/products', { name: 'New' }),
        visitor.patch(`/customers/${customerId}`, { name: 'New' }),
        visitor.delete(`/customers/${customerId}`),
        visitor.patch('/account', { name: 'New' }),
        visitor.post('/workspace/support-access', { hours: 72 }),
        visitor.post('/workspace/plan/portal'),
        visitor.put(`/platform/workspaces/${id}/plan`, {
          status: 'PILOT',
          reason,
        }),
      ]) {
        const res = await attempt.expect(403);
        expect(res.body).toMatchObject({
          message: 'The support can only read this workspace',
        });
      }

      // No copy of the data leaves the application.
      await visitor.get('/exports/workspace').expect(403);
      await visitor.get('/exports/customers').expect(403);
      await visitor.get(`/customers/${customerId}/personal-data`).expect(403);

      await leave(visitor);
      await staff.get(`/customers/${customerId}`).expect(404);
      await staffWorkspace.admin.get('/account').expect(200);
      expect(await auditOf(id)).toEqual([
        'support.access_granted',
        'support.session_started',
        'support.session_ended',
      ]);
      expect((await workspace.admin.get('/audit-logs')).status).toBe(200);
    });

    it('never opens another company', async () => {
      const { visitor } = await visit();
      const other = await company();
      const customerId = await other.workspace.customer();
      await visitor.get(`/customers/${customerId}`).expect(404);
      await leave(visitor);
    });

    it('ends at once when the company takes it back', async () => {
      const { customerId, id, visitor, workspace } = await visit();
      await workspace.admin.delete('/workspace/support-access').expect(204);
      await visitor.get(`/customers/${customerId}`).expect(401);
      // The session of the staff goes on, in its own workspace.
      await enter(id).expect(403);
      expect(await auditOf(id)).toEqual([
        'support.access_granted',
        'support.session_started',
        'support.access_revoked',
      ]);
    });

    it('goes on after a refresh, then comes back when it ends', async () => {
      const { id, workspace } = await company();
      await grant(workspace).expect(200);
      const login = await request(server)
        .post('/auth/login')
        .send({ email: staffWorkspace.email, password: PASSWORD })
        .expect(201);
      const client = new E2EClient(server);
      client.useToken((login.body as { accessToken: string }).accessToken);
      await client
        .post(`/platform/workspaces/${id}/support-session`, { reason })
        .expect(200);
      const refreshed = await refresh(sessionCookie(login));
      client.useToken(refreshed.accessToken);
      expect((await client.get('/account').expect(200)).body).toMatchObject({
        workspace: { id },
      });

      await workspace.admin.delete('/workspace/support-access').expect(204);
      const back = await refresh(refreshed.cookie);
      client.useToken(back.accessToken);
      const account = await client.get('/account').expect(200);
      expect(account.body).toMatchObject({ supportUntil: null });
      expect(
        (account.body as { workspace: { id: number } }).workspace.id,
      ).not.toBe(id);
    });

    async function refresh(cookie: string) {
      const res = await request(server)
        .post('/auth/refresh')
        .set('Origin', 'http://localhost:3001')
        .set('Cookie', cookie)
        .expect(200);

      return {
        accessToken: (res.body as { accessToken: string }).accessToken,
        cookie: sessionCookie(res),
      };
    }
  });
});
