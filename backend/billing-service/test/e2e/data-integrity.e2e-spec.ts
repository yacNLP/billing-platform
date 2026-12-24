import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { E2EClient } from '../utils/e2e-client';
import { PASSWORD, TestWorkspace, unique } from '../utils/e2e-billing';

jest.setTimeout(30_000);

const ROUNDS = 5;

describe('Data integrity e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    const testApp = await createE2eApp();
    app = testApp.app;
    server = testApp.server;
    // Concurrent requests need one shared listening server.
    await app.listen(0);
    prisma = app.get(PrismaService);
    workspace = await TestWorkspace.create(server);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('concurrent writes', () => {
    it('accepts a single payment per invoice', async () => {
      const planId = await workspace.plan();

      for (let round = 0; round < ROUNDS; round += 1) {
        const { id } = await workspace.subscribe(planId);
        const [invoice] = await workspace.invoices(id);

        const responses = await Promise.all(
          [1, 2, 3, 4].map(() => workspace.pay(invoice)),
        );

        const statuses = responses.map((res) => res.status);
        expect(statuses.filter((status) => status === 201)).toHaveLength(1);
        expect(statuses.every((s) => [201, 400, 409].includes(s))).toBe(true);
        expect(
          await prisma.payment.count({ where: { invoiceId: invoice.id } }),
        ).toBe(1);
      }
    });

    it('never leaves an invoice both paid and void', async () => {
      const planId = await workspace.plan();

      for (let round = 0; round < ROUNDS; round += 1) {
        const { id } = await workspace.subscribe(planId);
        const [invoice] = await workspace.invoices(id);

        await Promise.all([
          workspace.pay(invoice),
          workspace.admin.patch(`/invoices/${invoice.id}/void`),
        ]);

        const stored = await prisma.invoice.findUniqueOrThrow({
          where: { id: invoice.id },
          include: { payments: true },
        });
        const paid = stored.status === 'PAID';
        expect(stored.payments).toHaveLength(paid ? 1 : 0);
        expect(stored.voidedAt === null).toBe(paid);
      }
    });

    it('creates simultaneous subscriptions with distinct invoice numbers', async () => {
      const planId = await workspace.plan();

      const created = await Promise.all(
        Array.from({ length: 10 }, () => workspace.subscribe(planId)),
      );

      const invoices = await prisma.invoice.findMany({
        where: { subscriptionId: { in: created.map(({ id }) => id) } },
      });
      expect(new Set(invoices.map((i) => i.invoiceNumber)).size).toBe(10);
    });

    it('keeps at least one admin when two admins demote each other', async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const team = await TestWorkspace.create(server);
        const other = await team.addMember('ADMIN');
        const otherClient = new E2EClient(server);
        await otherClient.login({ email: other.email, password: PASSWORD });
        const owner = await prisma.user.findUniqueOrThrow({
          where: { email: team.email },
        });

        await Promise.all([
          team.admin.patch(`/team/members/${other.id}/role`, { role: 'USER' }),
          otherClient.patch(`/team/members/${owner.id}/role`, { role: 'USER' }),
        ]);

        expect(
          await prisma.user.count({
            where: { tenantId: owner.tenantId, role: 'ADMIN' },
          }),
        ).toBe(1);
      }
    });

    it('loads the sample data once', async () => {
      const { admin } = await TestWorkspace.create(server);

      const responses = await Promise.all(
        [1, 2, 3].map(() => admin.post('/demo/load-sample-data')),
      );

      const statuses = responses.map((res) => res.status);
      expect(statuses.filter((status) => status === 201)).toHaveLength(1);
      expect(statuses.filter((status) => status >= 500)).toHaveLength(0);
    });
  });

  describe('invalid input', () => {
    it.each([
      'customers',
      'products',
      'plans',
      'subscriptions',
      'invoices',
      'payments',
    ])('limits the page size of /%s', async (resource) => {
      await workspace.admin.get(`/${resource}?pageSize=101`).expect(400);
      await workspace.admin.get(`/${resource}?pageSize=100`).expect(200);
    });

    it('rejects null for required fields', async () => {
      const customerId = await workspace.customer();
      const productId = await workspace.product();
      const planId = await workspace.plan();

      await workspace.admin
        .patch(`/customers/${customerId}`, { name: null })
        .expect(400);
      await workspace.admin
        .patch(`/products/${productId}`, { name: null })
        .expect(400);
      await workspace.admin
        .patch(`/plans/${planId}`, { amount: null })
        .expect(400);
      await workspace.admin
        .patch(`/plans/${planId}`, { name: 'Renamed' })
        .expect(200);
    });

    it('answers 400 instead of 500 to a number out of range', async () => {
      await workspace.admin.get('/customers/99999999999').expect(400);
    });

    it('explains why a billed customer cannot be deleted', async () => {
      const { customerId } = await workspace.subscribe(await workspace.plan());

      await workspace.admin.delete(`/customers/${customerId}`).expect(409);
    });
  });

  describe('sessions', () => {
    it('applies a role change to tokens that were already issued', async () => {
      const member = await workspace.addMember('ADMIN');
      const memberClient = new E2EClient(server);
      await memberClient.login({ email: member.email, password: PASSWORD });

      await workspace.admin
        .patch(`/team/members/${member.id}/role`, { role: 'USER' })
        .expect(200);

      await memberClient
        .post('/customers', { name: 'No', email: `${unique()}@example.com` })
        .expect(403);
    });

    it('revokes the tokens issued before a password change', async () => {
      const team = await TestWorkspace.create(server);
      await prisma.user.update({
        where: { email: team.email },
        data: { passwordChangedAt: new Date(Date.now() + 2000) },
      });

      await team.admin.get('/customers').expect(401);
    });
  });
});
