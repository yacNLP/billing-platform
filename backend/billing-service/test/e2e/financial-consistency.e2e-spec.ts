import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestWorkspace } from '../utils/e2e-billing';

jest.setTimeout(30_000);

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

type Summary = {
  currencies: string[];
  totalRevenuePaid: number;
  revenueThisMonth: number;
  totalAmountDue: number;
  overdueAmount: number;
  estimatedMrr: number;
  activeMrr: number;
  pastDueMrr: number;
  suspendedMrr: number;
};

describe('Financial consistency e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    // Concurrent requests need one shared listening server.
    await app.listen(0);
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
  });

  afterAll(async () => {
    await app.close();
  });

  async function summary(): Promise<Summary> {
    const res = await workspace.admin.get('/analytics/summary').expect(200);
    return res.body as Summary;
  }

  /** Everything billed is either collected or still due. */
  async function expectBalanced(tenantId: number): Promise<Summary> {
    const billed = await prisma.invoice.aggregate({
      where: { tenantId, status: { not: 'VOID' } },
      _sum: { amountDue: true },
    });
    const totals = await summary();
    expect(totals.totalRevenuePaid + totals.totalAmountDue).toBe(
      billed._sum.amountDue ?? 0,
    );
    expect(totals.estimatedMrr).toBe(totals.activeMrr + totals.pastDueMrr);

    return totals;
  }

  async function suspend(id: number, effectiveAt: string): Promise<void> {
    const res = await workspace.admin
      .get(`/subscriptions/${id}/suspension-preview?effectiveAt=${effectiveAt}`)
      .expect(200);
    const { confirmation } = res.body as { confirmation: string };
    await workspace.admin
      .patch(`/subscriptions/${id}/suspend`, { effectiveAt, confirmation })
      .expect(200);
  }

  it('keeps the totals balanced through payments, voids and refunds', async () => {
    const plan = await workspace.plan({ interval: 'DAY', intervalCount: 10 });
    const { id, tenantId } = await workspace.subscribe(plan, {
      startDate: daysAgo(35),
    });
    await workspace.catchUp();
    const [first, second, third, fourth] = await workspace.invoices(id);
    expect(await expectBalanced(tenantId)).toMatchObject({
      totalRevenuePaid: 0,
      totalAmountDue: 4000,
    });

    await workspace.pay(first).expect(201);
    await workspace.pay(third).expect(201);
    expect(await expectBalanced(tenantId)).toMatchObject({
      totalRevenuePaid: 2000,
      revenueThisMonth: 2000,
      totalAmountDue: 2000,
    });

    // The service was cut before the third period.
    await suspend(id, daysAgo(17));
    await workspace.admin
      .patch(`/invoices/${fourth.id}/regularization`, {
        resolution: 'VOIDED',
        note: 'Service was cut',
      })
      .expect(200);
    expect(await expectBalanced(tenantId)).toMatchObject({
      totalRevenuePaid: 2000,
      totalAmountDue: 1000,
      estimatedMrr: 0,
    });

    // The refund happens elsewhere: the payment stays recorded as collected.
    await workspace.admin
      .patch(`/invoices/${third.id}/regularization`, {
        resolution: 'HANDLED_EXTERNALLY',
        note: 'Refunded by bank transfer',
      })
      .expect(200);
    expect(await expectBalanced(tenantId)).toMatchObject({
      totalRevenuePaid: 2000,
      totalAmountDue: 1000,
    });

    await workspace.pay(second).expect(201);
    expect(await expectBalanced(tenantId)).toMatchObject({
      totalRevenuePaid: 3000,
      totalAmountDue: 0,
      overdueAmount: 0,
    });
  });

  it('refuses partial and excessive payments, and changes nothing', async () => {
    const { id, tenantId } = await workspace.subscribe(await workspace.plan());
    const [invoice] = await workspace.invoices(id);

    for (const amount of [invoice.amountDue - 1, invoice.amountDue + 1]) {
      await workspace.pay({ ...invoice, amountDue: amount }).expect(400);
    }

    expect(await workspace.invoices(id)).toEqual([invoice]);
    expect(await prisma.payment.count({ where: { tenantId } })).toBe(0);
  });

  it('collects an invoice once when it is paid and voided at the same time', async () => {
    const plan = await workspace.plan();

    for (let round = 0; round < 6; round += 1) {
      const { id, tenantId } = await workspace.subscribe(plan);
      const [invoice] = await workspace.invoices(id);
      const [payment, voided] = await Promise.all([
        workspace.pay(invoice),
        workspace.admin.patch(`/invoices/${invoice.id}/void`),
      ]);

      expect(
        [payment.status, voided.status].filter((s) => s < 300),
      ).toHaveLength(1);
      const [after] = await workspace.invoices(id);
      expect(after).toMatchObject(
        payment.status === 201
          ? { status: 'PAID', amountPaid: invoice.amountDue }
          : { status: 'VOID', amountPaid: 0 },
      );
      expect(
        await prisma.payment.count({
          where: { invoiceId: invoice.id, status: 'SUCCESS' },
        }),
      ).toBe(payment.status === 201 ? 1 : 0);
      await expectBalanced(tenantId);
    }
  });

  // The API records no partial payment, but a row can come from elsewhere.
  it('never erases an amount already collected', async () => {
    const { id, tenantId } = await workspace.subscribe(await workspace.plan());
    const [invoice] = await workspace.invoices(id);
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: { amountPaid: 400 },
    });

    await workspace.admin.patch(`/invoices/${invoice.id}/void`).expect(409);

    expect((await workspace.invoices(id))[0]).toMatchObject({
      status: 'ISSUED',
      amountPaid: 400,
    });
    expect(await expectBalanced(tenantId)).toMatchObject({
      totalRevenuePaid: 400,
      totalAmountDue: 600,
    });
  });

  it('gives the amounts of one currency, and tells which ones exist', async () => {
    expect((await summary()).currencies).toEqual(['EUR']);

    // New plans use the currency of the workspace, but older data can mix them.
    const usdPlan = await workspace.plan();
    await prisma.plan.update({
      where: { id: usdPlan },
      data: { currency: 'USD' },
    });
    await workspace.subscribe(usdPlan);
    expect((await summary()).currencies).toEqual(['USD']);

    await workspace.subscribe(await workspace.plan());
    // The amounts used to add up both. Now each one has its own summary.
    expect(await summary()).toMatchObject({
      currency: 'EUR',
      currencies: ['EUR', 'USD'],
      totalAmountDue: 1000,
    });
  });
});
