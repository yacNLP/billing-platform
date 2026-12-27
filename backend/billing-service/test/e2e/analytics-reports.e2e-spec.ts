import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import type { AgingReport } from '../../src/analytics/aging-report.service';
import type {
  MrrMonth,
  MrrReport,
} from '../../src/analytics/mrr-report.service';
import type { RevenueReport } from '../../src/analytics/revenue-report.service';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestWorkspace } from '../utils/e2e-billing';
import { chooseVat } from '../utils/e2e-legal';

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
const monthOf = (date: Date) => date.toISOString().slice(0, 7);
/** Noon on the 10th, some months ago. */
const inMonth = (monthsAgo: number, day = 10) => {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, day, 12),
  );
};

describe('Analytics reports e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    await app.listen(0);
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
  });

  afterAll(() => app.close());

  const read = async <T>(path: string): Promise<T> =>
    (await workspace.admin.get(`/analytics/${path}`).expect(200)).body as T;
  /** The months from the oldest one asked to the current one. */
  const mrr = async (monthsAgo: number) =>
    read<MrrReport>(`mrr?from=${monthOf(inMonth(monthsAgo))}`);
  /** Records in the past what would take months. */
  const update = (id: number, data: object) =>
    prisma.subscription.update({ where: { id }, data });
  const assertAddsUp = (months: MrrMonth[]) => {
    months.forEach((month, index) => {
      expect(
        month.startMrr +
          month.newMrr +
          month.resumedMrr +
          month.expansionMrr -
          month.contractionMrr -
          month.suspendedMrr -
          month.churnedMrr,
      ).toBe(month.endMrr);
      expect(
        month.startCustomers +
          month.newCustomers +
          month.resumedCustomers -
          month.suspendedCustomers -
          month.lostCustomers,
      ).toBe(month.endCustomers);

      if (index > 0) {
        expect(month.startMrr).toBe(months[index - 1].endMrr);
      }
    });
  };

  describe('MRR', () => {
    it('follows a subscription from its start to its end', async () => {
      const planId = await workspace.plan({ amount: 2000 });
      const kept = await workspace.subscribe(planId, {
        startDate: inMonth(4).toISOString(),
      });
      const lost = await workspace.subscribe(await workspace.plan(), {
        startDate: inMonth(3).toISOString(),
      });
      await update(lost.id, {
        status: 'CANCELED',
        canceledAt: inMonth(1),
        endedAt: inMonth(1),
      });
      const { tenantId } = await prisma.subscription.findUniqueOrThrow({
        where: { id: kept.id },
      });
      await prisma.subscriptionChange.create({
        data: {
          tenantId,
          subscriptionId: kept.id,
          fromPlanId: planId,
          fromQuantity: 1,
          fromAmount: 1500,
          fromInterval: 'MONTH',
          fromIntervalCount: 1,
          planId,
          quantity: 1,
          amount: 2000,
          interval: 'MONTH',
          intervalCount: 1,
          appliedAt: inMonth(2),
          effectiveAt: inMonth(2),
        },
      });

      const { months, currency } = await mrr(4);
      expect(currency).toBe('EUR');
      expect(months).toHaveLength(5);
      expect(months.map(({ endMrr }) => endMrr)).toEqual([
        1500, 2500, 3000, 2000, 2000,
      ]);
      expect(months[0]).toMatchObject({ newMrr: 1500, newCustomers: 1 });
      expect(months[1]).toMatchObject({ newMrr: 1000, newCustomers: 1 });
      expect(months[2]).toMatchObject({ expansionMrr: 500, newMrr: 0 });
      expect(months[3]).toMatchObject({ churnedMrr: 1000, lostCustomers: 1 });
      expect(months[4]).toMatchObject({ isCurrent: true, churnedMrr: 0 });
      assertAddsUp(months);
    });

    it('ends with the MRR of the dashboard', async () => {
      const amounts = [
        { quantity: 3 },
        { discount: { rate: 1550 } },
        { planId: await workspace.plan({ interval: 'WEEK', amount: 777 }) },
        { planId: await workspace.plan({ interval: 'YEAR', amount: 9999 }) },
        { planId: await workspace.plan({ trialDays: 30 }) },
        { startDate: new Date(Date.now() + 5 * DAY_MS).toISOString() },
      ];

      for (const { planId, ...dto } of amounts as {
        planId?: number;
        [key: string]: unknown;
      }[]) {
        await workspace.subscribe(planId ?? (await workspace.plan()), dto);
      }

      const { months } = await mrr(0);
      const summary = await read<{ estimatedMrr: number }>('summary');
      expect(summary.estimatedMrr).toBeGreaterThan(3000);
      expect(months).toHaveLength(1);
      expect(months[0]).toMatchObject({
        endMrr: summary.estimatedMrr,
        endCustomers: 4,
      });
      assertAddsUp(months);
    });

    it('tells a suspension from a loss', async () => {
      const { id } = await workspace.subscribe(await workspace.plan(), {
        startDate: inMonth(3).toISOString(),
      });
      const { tenantId } = await update(id, {});
      await prisma.subscriptionSuspension.create({
        data: {
          tenantId,
          subscriptionId: id,
          suspendedAt: inMonth(2),
          endedAt: inMonth(1),
          endReason: 'RESUMED',
        },
      });

      const { months } = await mrr(3);
      expect(months[1]).toMatchObject({
        suspendedMrr: 1000,
        suspendedCustomers: 1,
        churnedMrr: 0,
        lostCustomers: 0,
        endMrr: 0,
      });
      expect(months[2]).toMatchObject({
        resumedMrr: 1000,
        resumedCustomers: 1,
        newCustomers: 0,
      });
      assertAddsUp(months);
    });

    it('sees a new subscription to the same product as the same contract', async () => {
      const productId = await workspace.product();
      const customerId = await workspace.customer();
      const first = await workspace.subscribe(
        await workspace.plan({ productId }),
        { customerId, startDate: inMonth(2).toISOString() },
      );
      await update(first.id, {
        status: 'CANCELED',
        isReplaced: true,
        endedAt: inMonth(1),
      });
      await workspace.subscribe(
        await workspace.plan({ productId, amount: 1800 }),
        { customerId, startDate: inMonth(1).toISOString() },
      );

      const { months } = await mrr(2);
      expect(months[1]).toMatchObject({
        expansionMrr: 800,
        newMrr: 0,
        churnedMrr: 0,
        endCustomers: 1,
      });
    });

    it('puts the first of a month, at midnight, in this month', async () => {
      const start = new Date(`${monthOf(inMonth(1))}-01T00:00:00.000Z`);
      const { id } = await workspace.subscribe(await workspace.plan(), {
        startDate: start.toISOString(),
      });
      await update(id, {
        status: 'EXPIRED',
        endedAt: new Date(`${monthOf(new Date())}-01T00:00:00.000Z`),
      });

      const { months } = await mrr(2);
      expect(months.map(({ newMrr }) => newMrr)).toEqual([0, 1000, 0]);
      expect(months.map(({ churnedMrr }) => churnedMrr)).toEqual([0, 0, 1000]);
    });

    it('says how many older subscriptions it cannot date', async () => {
      const { id } = await workspace.subscribe(await workspace.plan());
      await update(id, { status: 'CANCELED' });

      expect(await mrr(0)).toMatchObject({ undatedSubscriptions: 1 });
    });
  });

  it('counts the revenue by month, and agrees with the documents', async () => {
    await chooseVat(workspace);
    const { id } = await workspace.subscribe(await workspace.plan(), {
      startDate: inMonth(1).toISOString(),
    });
    const [invoice] = await workspace.invoices(id);
    // Issued today, whatever the period: 10 € and 2 € of VAT.
    await workspace.admin
      .post(`/invoices/${invoice.id}/credit-notes`, {
        reason: 'Part not due',
        lines: [
          {
            invoiceLineId: (
              await prisma.invoiceLine.findFirstOrThrow({
                where: { invoiceId: invoice.id },
              })
            ).id,
            amount: 400,
          },
        ],
        remainingAfter: 720,
      })
      .expect(201);
    await workspace.admin
      .post('/payments', {
        invoiceId: invoice.id,
        amount: 720,
        currency: 'EUR',
        status: 'SUCCESS',
        paidAt: inMonth(1).toISOString(),
        remainingAfter: 0,
      })
      .expect(201);

    const { months } = await read<RevenueReport>(
      `revenue?from=${monthOf(inMonth(1))}`,
    );
    expect(months).toEqual([
      expect.objectContaining({ invoiced: 0, collected: 720, received: 720 }),
      expect.objectContaining({
        invoices: 1,
        creditNotes: 1,
        invoiced: 1000,
        credited: 400,
        revenue: 600,
        tax: 120,
        collected: 0,
      }),
    ]);
    const summary = await read<{ totalRevenuePaid: number }>('summary');
    expect(months[0].collected).toBe(summary.totalRevenuePaid);
  });

  it('sorts what is due by age, the latest customers first', async () => {
    const lateness = [-5, 1, 30, 31, 60, 61, 91];
    const customers = [await workspace.customer(), await workspace.customer()];

    for (const [index, late] of lateness.entries()) {
      const { id } = await workspace.subscribe(await workspace.plan(), {
        customerId: customers[index === 0 ? 0 : 1],
      });
      await prisma.invoice.updateMany({
        where: { subscriptionId: id },
        // An hour of margin: the report is read a moment later.
        data: { dueAt: new Date(daysAgo(late).getTime() + 3_600_000) },
      });
    }

    const report = await read<AgingReport>('aging?pageSize=1');
    expect(report.totals).toEqual({
      notDue: 1000,
      days1To30: 2000,
      days31To60: 2000,
      days61To90: 1000,
      over90: 1000,
      total: 7000,
    });
    expect(report).toMatchObject({ invoices: 7, totalCustomers: 2 });
    expect(report.customers).toMatchObject([
      { id: customers[1], total: 6000, notDue: 0 },
    ]);
    const next = await read<AgingReport>('aging?pageSize=1&page=2');
    expect(next.customers).toMatchObject([{ id: customers[0], total: 1000 }]);
    expect(next.totals).toEqual(report.totals);
    const summary = await read<{ totalAmountDue: number }>('summary');
    expect(summary.totalAmountDue).toBe(report.totals.total);
  });

  it('never adds up two currencies', async () => {
    const usdPlan = await workspace.plan();
    await workspace.subscribe(await workspace.plan({ amount: 500 }));
    // Older data: new plans use the currency of the workspace.
    await prisma.plan.update({
      where: { id: usdPlan },
      data: { currency: 'USD' },
    });
    await workspace.subscribe(usdPlan);

    for (const [currency, amount] of [
      ['EUR', 500],
      ['USD', 1000],
    ] as const) {
      const query = `currency=${currency}`;
      const found = { currency, currencies: ['EUR', 'USD'] };
      expect(await read(`summary?${query}`)).toMatchObject({
        ...found,
        estimatedMrr: amount,
        totalAmountDue: amount,
      });
      const report = await read<MrrReport>(`mrr?${query}`);
      expect(report).toMatchObject(found);
      expect(report.months[11].endMrr).toBe(amount);
      const revenue = await read<RevenueReport>(`revenue?${query}`);
      expect(revenue.months[11].revenue).toBe(amount);
      const aging = await read<AgingReport>(`aging?${query}`);
      expect(aging.totals.total).toBe(amount);
    }
  });

  it('shows nothing of another company', async () => {
    await workspace.subscribe(await workspace.plan());
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);

    expect((await mrr(0)).months[0]).toMatchObject({
      endMrr: 0,
      endCustomers: 0,
    });
    const revenue = await read<RevenueReport>('revenue');
    expect(revenue.months).toHaveLength(12);
    expect(revenue.months.every((month) => month.invoiced === 0)).toBe(true);
    expect(await read('aging')).toMatchObject({
      invoices: 0,
      customers: [],
      totalCustomers: 0,
      totals: { total: 0 },
    });
  });

  it('refuses a period that means nothing', async () => {
    const next = monthOf(inMonth(-1));

    for (const query of [
      'from=2027-13',
      'from=2027-1-1',
      `to=${next}`,
      `from=${monthOf(new Date())}&to=${monthOf(inMonth(2))}`,
      `from=${monthOf(inMonth(36))}`,
      'currency=XXXX',
    ]) {
      await workspace.admin.get(`/analytics/mrr?${query}`).expect(400);
      await workspace.admin.get(`/analytics/revenue?${query}`).expect(400);
    }
  });
});
