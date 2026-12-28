import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import request from 'supertest';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, PASSWORD, TestWorkspace, unique } from '../utils/e2e-billing';
import { TERMS_VERSION } from '../../src/terms/terms';

describe('Validation e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
    workspace = await TestWorkspace.create(server);
  });

  afterAll(async () => {
    await app.close();
  });

  const signup = (overrides: object) =>
    request(server)
      .post('/auth/signup')
      .send({
        companyName: 'Company',
        email: `v_${unique()}@example.com`,
        password: PASSWORD,
        acceptedTerms: TERMS_VERSION,
        ...overrides,
      });

  it('refuses what a column or a document could not hold', async () => {
    await signup({ companyName: 'x'.repeat(201) }).expect(400);
    await signup({ defaultCurrency: 'ZZZ' }).expect(400);
    // 73 bytes: bcrypt would silently ignore the last one.
    await signup({ password: `${'é'.repeat(36)}x` }).expect(400);
    await signup({ password: 'é'.repeat(36) }).expect(201);
    await signup({ defaultCurrency: 'jpy' }).expect(201);
  });

  it('refuses the plans in another currency than the workspace', async () => {
    const plan = {
      code: `P_${unique()}`,
      name: 'Plan',
      amount: 1000,
      interval: 'MONTH',
      intervalCount: 1,
      trialDays: 0,
      productId: await workspace.product(),
    };
    await workspace.admin
      .post('/plans', { ...plan, currency: 'USD' })
      .expect(400);
    const body: unknown = (
      await workspace.admin
        .post('/plans', { ...plan, currency: 'EUR' })
        .expect(201)
    ).body;
    const { id } = body as { id: number };
    await workspace.admin
      .patch(`/plans/${id}`, { currency: 'USD' })
      .expect(400);

    const settings = {
      companyName: 'Company',
      billingEmail: 'billing@example.com',
      addressLine1: '1 rue',
      city: 'Paris',
      postalCode: '75001',
      country: 'France',
      paymentTerms: 30,
    };
    await workspace.admin
      .put('/tenant-settings', { ...settings, defaultCurrency: 'USD' })
      .expect(409);
    await workspace.admin
      .put('/tenant-settings', { ...settings, defaultCurrency: 'EUR' })
      .expect(200);
  });

  it('refuses a payment in the future and impossible dates', async () => {
    const planId = await workspace.plan();
    const { id, customerId } = await workspace.subscribe(planId);
    const [invoice] = await workspace.invoices(id);
    const payment = {
      invoiceId: invoice.id,
      status: 'SUCCESS',
      amount: invoice.amountDue,
      currency: 'EUR',
    };

    for (const paidAt of [
      new Date(Date.now() + 2 * DAY_MS).toISOString(),
      '0202-01-01T00:00:00.000Z',
    ]) {
      await workspace.admin
        .post('/payments', { ...payment, paidAt })
        .expect(400);
    }

    await workspace.admin
      .post('/subscriptions', { customerId, planId, startDate: '20270-01-01' })
      .expect(400);
    await workspace.admin
      .post('/invoices', {
        subscriptionId: id,
        customerId,
        amountDue: 100,
        currency: 'USD',
        periodStart: '2020-01-01T00:00:00.000Z',
        periodEnd: '2020-02-01T00:00:00.000Z',
        dueAt: '2030-01-01T00:00:00.000Z',
      })
      .expect(400);
  });

  it('numbers without gap nor duplicate, also after an older version', async () => {
    const { tenantId } = await prisma.user.findUniqueOrThrow({
      where: { email: workspace.email },
    });
    const planId = await workspace.plan();
    const numbers = async () =>
      (
        await prisma.invoice.findMany({
          where: { tenantId },
          orderBy: { id: 'asc' },
          select: { invoiceNumber: true },
        })
      ).map(({ invoiceNumber }) => Number(invoiceNumber.split('-')[2]));

    await Promise.all(
      Array.from({ length: 8 }, () => workspace.subscribe(planId)),
    );
    const before = await numbers();
    expect(before).toEqual(before.map((_, index) => index + 1));

    // A version that does not know the counter issued the last invoices.
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { lastInvoiceNumber: 2 },
    });
    await workspace.subscribe(planId);
    expect(await numbers()).toEqual([...before, before.length + 1]);
  });

  it('cancels a change that cannot be audited', async () => {
    const { tenantId } = await prisma.user.findUniqueOrThrow({
      where: { email: workspace.email },
    });
    // The audit entry of this tenant is refused by the database.
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "AuditLog" ADD CONSTRAINT "test_refuse" CHECK ("tenantId" <> ${tenantId}) NOT VALID`,
    );

    try {
      await workspace.admin
        .post('/products', { name: 'Not audited' })
        .expect(500);
    } finally {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE "AuditLog" DROP CONSTRAINT "test_refuse"',
      );
    }

    expect(await prisma.product.count({ where: { name: 'Not audited' } })).toBe(
      0,
    );
  });
});
