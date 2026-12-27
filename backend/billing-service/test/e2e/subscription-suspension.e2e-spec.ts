import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { AuditLogsService } from '../../src/audit-logs/audit-logs.service';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import {
  DAY_MS,
  PASSWORD,
  TestInvoice,
  TestSubscription,
  TestWorkspace,
} from '../utils/e2e-billing';
import { E2EClient } from '../utils/e2e-client';

jest.setTimeout(30_000);

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

type Change = 'suspension' | 'resumption';

type InvoiceSummary = { id: number };

type Preview = {
  confirmation: string;
  resultingStatus: string;
  cycle: 'KEPT' | 'NEW';
  currentPeriod: { periodStart: string; periodEnd: string };
  periodsToBill: unknown[];
  invoicesKept: InvoiceSummary[];
  invoicesToReview: InvoiceSummary[];
  pendingRegularizations: InvoiceSummary[];
  outstanding: { currency: string; amount: number; overdueAmount: number }[];
};

describe('Subscription suspension e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    const testApp = await createE2eApp();
    app = testApp.app;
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

  const preview = (id: number, change: Change, effectiveAt: string) =>
    workspace.admin.get(
      `/subscriptions/${id}/${change}-preview?effectiveAt=${effectiveAt}`,
    );

  const confirm = (
    id: number,
    change: Change,
    effectiveAt: string,
    confirmation: string,
  ) =>
    workspace.admin.patch(
      `/subscriptions/${id}/${change === 'suspension' ? 'suspend' : 'resume'}`,
      { effectiveAt, confirmation, note: 'Confirmed with the operator' },
    );

  async function apply(
    id: number,
    change: Change,
    effectiveAt: string,
  ): Promise<Preview> {
    const res = await preview(id, change, effectiveAt).expect(200);
    const consequences = res.body as Preview;
    await confirm(id, change, effectiveAt, consequences.confirmation).expect(
      200,
    );

    return consequences;
  }

  const suspend = (id: number, at: string) => apply(id, 'suspension', at);
  const resume = (id: number, at: string) => apply(id, 'resumption', at);

  async function subscribe(
    startDate: string,
    plan: Record<string, unknown> = {},
  ): Promise<TestSubscription> {
    return workspace.subscribe(await workspace.plan(plan), { startDate });
  }

  async function makeOverdue(invoice: TestInvoice): Promise<void> {
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: { dueAt: new Date(Date.now() - DAY_MS) },
    });
    await workspace.runJob('mark-overdue-invoices');
    await workspace.runJob('update-past-due-subscriptions');
  }

  async function runAllJobs(): Promise<void> {
    await workspace.runJob('mark-overdue-invoices');
    await workspace.runJob('update-past-due-subscriptions');
    await workspace.runJob('expire-ended-subscriptions');
    await workspace.catchUp();
    await workspace.runJob('generate-due-invoices');
  }

  async function status(id: number): Promise<string> {
    return (await workspace.subscription(id)).status;
  }

  async function analytics() {
    const res = await workspace.admin.get('/analytics/summary').expect(200);
    return res.body as Record<string, number>;
  }

  async function actionTypes(id: number): Promise<string[]> {
    const res = await workspace.admin.get('/revenue-actions').expect(200);
    const { data } = res.body as {
      data: { type: string; entityType: string; entityId: number }[];
    };

    return data
      .filter((a) => a.entityType === 'subscription' && a.entityId === id)
      .map((a) => a.type);
  }

  function expectNoOverlap(invoices: TestInvoice[]): void {
    const billed = invoices.filter((invoice) => invoice.status !== 'VOID');

    billed.slice(1).forEach((invoice, index) => {
      expect(invoice.periodStart >= billed[index].periodEnd).toBe(true);
    });
  }

  describe('suspension', () => {
    it('stops billing, keeps the debt due and separates the MRR', async () => {
      const { id } = await subscribe(daysAgo(20), {
        interval: 'DAY',
        intervalCount: 15,
      });
      const [invoice] = await workspace.invoices(id);
      await makeOverdue(invoice);
      const mrr = (await analytics()).estimatedMrr;
      expect(await analytics()).toMatchObject({
        activeMrr: 0,
        pastDueMrr: mrr,
        suspendedMrr: 0,
      });

      await suspend(id, daysAgo(10));
      await runAllJobs();

      expect(await status(id)).toBe('SUSPENDED');
      expect(await workspace.invoices(id)).toEqual([
        expect.objectContaining({ id: invoice.id, status: 'OVERDUE' }),
      ]);
      expect(await analytics()).toMatchObject({
        estimatedMrr: 0,
        activeMrr: 0,
        pastDueMrr: 0,
        suspendedMrr: mrr,
        suspendedSubscriptions: 1,
        overdueAmount: invoice.amountDue,
      });
    });

    it('writes nothing during a preview, and needs its confirmation', async () => {
      const { id } = await subscribe(daysAgo(5));
      const at = daysAgo(1);
      await preview(id, 'suspension', at).expect(200);
      expect(await status(id)).toBe('ACTIVE');

      await confirm(id, 'suspension', at, 'something else').expect(409);
      await workspace.admin
        .patch(`/subscriptions/${id}/suspend`, { effectiveAt: at })
        .expect(400);

      // The debt shown by the preview is paid before the confirmation.
      const res = await preview(id, 'suspension', at).expect(200);
      const [invoice] = await workspace.invoices(id);
      await workspace.pay(invoice).expect(201);
      await confirm(
        id,
        'suspension',
        at,
        (res.body as Preview).confirmation,
      ).expect(409);
      expect(await status(id)).toBe('ACTIVE');
    });

    it('refuses dates that cannot be true', async () => {
      const { id } = await subscribe(daysAgo(5));

      await preview(id, 'suspension', daysAgo(-1)).expect(400);
      await preview(id, 'suspension', daysAgo(6)).expect(400);
      await preview(id, 'suspension', 'yesterday').expect(400);
      await preview(id, 'resumption', daysAgo(1)).expect(409);

      await suspend(id, daysAgo(3));
      await preview(id, 'resumption', daysAgo(4)).expect(400);
      await resume(id, daysAgo(2));
      await preview(id, 'suspension', daysAgo(2.5)).expect(400);
    });

    it('bills the periods started before it, and none after', async () => {
      const { id } = await subscribe(daysAgo(25), {
        interval: 'DAY',
        intervalCount: 10,
      });

      const { periodsToBill } = await suspend(id, daysAgo(12));
      await runAllJobs();

      expect(periodsToBill).toHaveLength(1);
      const invoices = await workspace.invoices(id);
      expect(invoices).toHaveLength(2);
      expect(invoices[1].periodStart).toBe(invoices[0].periodEnd);
    });

    it('refuses a manual invoice for a suspended period', async () => {
      const { id, customerId } = await subscribe(daysAgo(20), {
        interval: 'DAY',
        intervalCount: 10,
      });
      await suspend(id, daysAgo(15));

      await workspace.admin
        .post('/invoices', {
          customerId,
          subscriptionId: id,
          amountDue: 1000,
          periodStart: daysAgo(8),
          periodEnd: daysAgo(4),
          dueAt: daysAgo(-10),
        })
        .expect(409);
    });

    it('saves the status and its history together, or not at all', async () => {
      const { id } = await subscribe(daysAgo(5));
      const at = daysAgo(1);
      const res = await preview(id, 'suspension', at).expect(200);
      const { confirmation } = res.body as Preview;
      const recordIn = jest
        .spyOn(AuditLogsService.prototype, 'recordIn')
        .mockRejectedValue(new Error('history unavailable'));

      try {
        await confirm(id, 'suspension', at, confirmation).expect(500);
      } finally {
        recordIn.mockRestore();
      }

      expect(await status(id)).toBe('ACTIVE');
      expect(
        await prisma.subscriptionSuspension.count({
          where: { subscriptionId: id },
        }),
      ).toBe(0);
    });
  });

  describe('retroactive suspension', () => {
    async function suspendRetroactively() {
      const { id } = await subscribe(daysAgo(35), {
        interval: 'DAY',
        intervalCount: 10,
      });
      await workspace.catchUp();
      const invoices = await workspace.invoices(id);
      expect(invoices).toHaveLength(4);
      const suspendedAt = daysAgo(28);
      await workspace.pay(invoices[1]).expect(201);
      await makeOverdue(invoices[2]);
      const consequences = await suspend(id, suspendedAt);

      return { id, invoices, consequences };
    }

    const regularize = (invoiceId: number, resolution: string) =>
      workspace.admin.patch(`/invoices/${invoiceId}/regularization`, {
        resolution,
        note: 'Agreed with the customer',
      });

    it('changes no invoice, and asks for a decision on each one', async () => {
      const { id, invoices, consequences } = await suspendRetroactively();

      expect(consequences.invoicesKept.map((i) => i.id)).toEqual([
        invoices[0].id,
      ]);
      expect(consequences.invoicesToReview.map((i) => i.id)).toEqual(
        invoices.slice(1).map((i) => i.id),
      );
      expect((await workspace.invoices(id)).map((i) => i.status)).toEqual([
        'ISSUED',
        'PAID',
        'OVERDUE',
        'ISSUED',
      ]);
      const actions = await workspace.admin
        .get('/revenue-actions?type=INVOICE_REGULARIZATION')
        .expect(200);
      expect(actions.body).toMatchObject({ total: 3 });
    });

    it('blocks the resumption until each decision is made', async () => {
      const { id, invoices } = await suspendRetroactively();
      const [kept, paid, overdue, issued] = invoices;
      expect(await actionTypes(id)).toEqual([]);
      const at = daysAgo(1);
      const blocked = await preview(id, 'resumption', at).expect(200);
      const consequences = blocked.body as Preview;
      expect(consequences.pendingRegularizations).toHaveLength(3);
      await confirm(id, 'resumption', at, consequences.confirmation).expect(
        409,
      );

      await regularize(kept.id, 'VOIDED').expect(409);
      await regularize(paid.id, 'VOIDED').expect(409);
      await regularize(paid.id, 'HANDLED_EXTERNALLY').expect(200);
      await regularize(overdue.id, 'HANDLED_EXTERNALLY').expect(400);
      await regularize(overdue.id, 'VOIDED').expect(200);
      await regularize(overdue.id, 'KEPT_DUE').expect(409);
      // The usual button is a decision too.
      await workspace.admin.patch(`/invoices/${issued.id}/void`).expect(200);

      const { cycle, currentPeriod } = await resume(id, at);

      expect(cycle).toBe('NEW');
      expect(currentPeriod.periodStart).toBe(
        `${at.slice(0, 10)}T00:00:00.000Z`,
      );
      const after = await workspace.invoices(id);
      expect(after.map((i) => i.status)).toEqual([
        'ISSUED',
        'PAID',
        'VOID',
        'VOID',
        'ISSUED',
      ]);
      expect(after[4].periodStart).toBe(currentPeriod.periodStart);
    });

    it('does not bill again the days of an invoice that is kept', async () => {
      const { id, invoices } = await suspendRetroactively();
      for (const invoice of invoices.slice(1)) {
        await regularize(invoice.id, 'KEPT_DUE').expect(200);
      }

      const { cycle } = await resume(id, daysAgo(1));

      expect(cycle).toBe('KEPT');
      expect(await workspace.invoices(id)).toHaveLength(4);
      expect((await workspace.subscription(id)).currentPeriodEnd).toBe(
        invoices[3].periodEnd,
      );
    });
  });

  describe('resumption', () => {
    it('keeps the cycle inside a billed period, and bills at its end', async () => {
      const created = await subscribe(daysAgo(20), {
        interval: 'DAY',
        intervalCount: 15,
      });
      const { id } = created;
      await suspend(id, daysAgo(15));

      const { cycle, currentPeriod } = await resume(id, daysAgo(10));

      expect(cycle).toBe('KEPT');
      expect(currentPeriod.periodEnd).toBe(created.currentPeriodEnd);
      expect(await workspace.invoices(id)).toHaveLength(1);

      await runAllJobs();
      const invoices = await workspace.invoices(id);
      expect(invoices).toHaveLength(2);
      expect(invoices[1].periodStart).toBe(created.currentPeriodEnd);
    });

    it('starts a new cycle after the billed period, at the end of a month', async () => {
      const { id } = await subscribe('2026-01-15T00:00:00.000Z');
      await suspend(id, '2026-01-20T00:00:00.000Z');

      const { cycle } = await resume(id, '2026-03-31T00:00:00.000Z');
      await workspace.catchUp();

      expect(cycle).toBe('NEW');
      const invoices = await workspace.invoices(id);
      expect(
        invoices
          .slice(0, 5)
          .map((i) => [i.periodStart.slice(0, 10), i.periodEnd.slice(0, 10)]),
      ).toEqual([
        ['2026-01-15', '2026-02-15'],
        ['2026-03-31', '2026-04-30'],
        ['2026-04-30', '2026-05-31'],
        ['2026-05-31', '2026-06-30'],
        ['2026-06-30', '2026-07-31'],
      ]);
      expectNoOverlap(invoices);
    });

    it('supports several suspensions without any double billing', async () => {
      const { id } = await subscribe(daysAgo(60), {
        interval: 'DAY',
        intervalCount: 10,
      });
      // Billed: 60-50. Suspended 58-55 and 53-45. New cycle at 45: 45-35.
      await suspend(id, daysAgo(58));
      expect((await resume(id, daysAgo(55))).cycle).toBe('KEPT');
      await suspend(id, daysAgo(53));
      expect((await resume(id, daysAgo(45))).cycle).toBe('NEW');
      // Suspended 30-22: 35-25 started before it, and covers until 25.
      const second = await suspend(id, daysAgo(30));
      expect(second.periodsToBill).toHaveLength(1);
      expect((await resume(id, daysAgo(22))).cycle).toBe('NEW');
      await runAllJobs();

      const invoices = await workspace.invoices(id);
      // 60, 45, 35, 22, 12, 2.
      expect(invoices).toHaveLength(6);
      expectNoOverlap(invoices);
      expect(
        await prisma.subscriptionSuspension.count({
          where: { subscriptionId: id, endReason: 'RESUMED' },
        }),
      ).toBe(3);
    });

    it('is never triggered by a payment', async () => {
      const { id } = await subscribe(daysAgo(20));
      const [invoice] = await workspace.invoices(id);
      await makeOverdue(invoice);
      await suspend(id, daysAgo(2));
      expect(await actionTypes(id)).toEqual([]);

      await workspace.pay(invoice).expect(201);
      await runAllJobs();

      expect(await status(id)).toBe('SUSPENDED');
      expect(await actionTypes(id)).toEqual(['READY_TO_RESUME']);
      await resume(id, daysAgo(1));
      expect(await status(id)).toBe('ACTIVE');
    });

    it('is possible with a debt, shown first, and returns to past due', async () => {
      const { id } = await subscribe(daysAgo(20));
      const [invoice] = await workspace.invoices(id);
      await makeOverdue(invoice);
      await suspend(id, daysAgo(2));

      const { outstanding, resultingStatus } = await resume(id, daysAgo(1));

      expect(outstanding).toEqual([
        { currency: 'EUR', amount: 1000, overdueAmount: 1000, invoices: 1 },
      ]);
      expect(resultingStatus).toBe('PAST_DUE');
      expect(await status(id)).toBe('PAST_DUE');
      await workspace.pay(invoice).expect(201);
      expect(await status(id)).toBe('ACTIVE');
    });

    it('never bills the trial', async () => {
      const { id, trialEnd } = await subscribe(daysAgo(10), { trialDays: 8 });
      await suspend(id, daysAgo(9));
      expect((await resume(id, daysAgo(7))).cycle).toBe('KEPT');
      expect(await workspace.invoices(id)).toHaveLength(0);

      await suspend(id, daysAgo(5));
      expect((await resume(id, daysAgo(1))).cycle).toBe('NEW');
      const [first, ...others] = await workspace.invoices(id);
      expect(others).toHaveLength(0);
      expect(first.periodStart > trialEnd!).toBe(true);
    });
  });

  describe('end of a suspended subscription', () => {
    it('cancels it for good', async () => {
      const { id } = await subscribe(daysAgo(20));
      await suspend(id, daysAgo(2));
      const cancel = (cancelAtPeriodEnd: boolean) =>
        workspace.admin.patch(`/subscriptions/${id}/cancel`, {
          cancelAtPeriodEnd,
        });
      await cancel(true).expect(400);

      await cancel(false).expect(200);

      await preview(id, 'resumption', daysAgo(1)).expect(409);
      await runAllJobs();
      expect(await status(id)).toBe('CANCELED');
      expect(
        await prisma.subscriptionSuspension.findFirst({
          where: { subscriptionId: id },
        }),
      ).toMatchObject({ endReason: 'CANCELED' });
    });

    it('expires at the end of its period when it was set not to renew', async () => {
      const { id, currentPeriodEnd } = await workspace.subscribe(
        await workspace.plan({ interval: 'DAY', intervalCount: 10 }),
        { startDate: daysAgo(12), cancelAtPeriodEnd: true },
      );
      await suspend(id, daysAgo(5));
      await preview(id, 'resumption', daysAgo(1)).expect(409);

      await workspace.runJob('expire-ended-subscriptions');

      expect(await workspace.subscription(id)).toMatchObject({
        status: 'EXPIRED',
        endedAt: currentPeriodEnd,
      });
      expect(
        await prisma.subscriptionSuspension.findFirst({
          where: { subscriptionId: id },
        }),
      ).toMatchObject({ endReason: 'EXPIRED' });
    });

    it('is replaced only once confirmed', async () => {
      const { id, customerId } = await subscribe(daysAgo(20));
      await suspend(id, daysAgo(2));
      const planId = await workspace.planToReplace(id);
      await workspace.admin
        .post('/subscriptions', { customerId, planId })
        .expect(409);

      await workspace.subscribe(planId, {
        customerId,
        replacementConfirmation: await workspace.replacementConfirmation(id),
      });

      expect(await status(id)).toBe('CANCELED');
      expect(
        await prisma.subscriptionSuspension.findFirst({
          where: { subscriptionId: id },
        }),
      ).toMatchObject({ endReason: 'REPLACED' });
      expect((await workspace.invoices(id))[0].status).toBe('ISSUED');
    });
  });

  describe('concurrency', () => {
    it('records one suspension when the request is sent several times', async () => {
      const { id } = await subscribe(daysAgo(20));
      const at = daysAgo(2);
      const res = await preview(id, 'suspension', at).expect(200);
      const { confirmation } = res.body as Preview;

      await Promise.all(
        [1, 2, 3, 4].map(() =>
          confirm(id, 'suspension', at, confirmation).expect(200),
        ),
      );
      const resumption = await preview(id, 'resumption', daysAgo(1)).expect(
        200,
      );
      const resumedAt = (resumption.body as { effectiveAt: string })
        .effectiveAt;
      await Promise.all(
        [1, 2, 3, 4].map(() =>
          confirm(
            id,
            'resumption',
            resumedAt,
            (resumption.body as Preview).confirmation,
          ).expect(200),
        ),
      );

      expect(
        await prisma.subscriptionSuspension.count({
          where: { subscriptionId: id },
        }),
      ).toBe(1);
      expect(
        await prisma.auditLog.count({
          where: {
            entityId: id,
            action: { in: ['subscription.suspended', 'subscription.resumed'] },
          },
        }),
      ).toBe(2);
    });

    it('ends up active when the debt is paid during the resumption', async () => {
      for (let round = 0; round < 6; round += 1) {
        const { id } = await subscribe(daysAgo(20));
        const [invoice] = await workspace.invoices(id);
        await makeOverdue(invoice);
        await suspend(id, daysAgo(2));
        const at = daysAgo(1);
        const res = await preview(id, 'resumption', at).expect(200);

        const [payment, resumption] = await Promise.all([
          workspace.pay(invoice),
          confirm(id, 'resumption', at, (res.body as Preview).confirmation),
        ]);

        expect(payment.status).toBe(201);
        // Refused when the payment came first, as the debt shown has changed.
        expect(['200 ACTIVE', '409 SUSPENDED']).toContain(
          `${resumption.status} ${await status(id)}`,
        );
      }
    });

    it('stays consistent with jobs, payments and cancellations at once', async () => {
      for (let round = 0; round < 6; round += 1) {
        const { id } = await subscribe(daysAgo(25), {
          interval: 'DAY',
          intervalCount: 10,
        });
        const [invoice] = await workspace.invoices(id);
        await makeOverdue(invoice);
        const at = daysAgo(12);
        const res = await preview(id, 'suspension', at).expect(200);
        const { confirmation } = res.body as Preview;

        const responses = await Promise.all([
          confirm(id, 'suspension', at, confirmation),
          workspace.admin.post('/admin/jobs/renew-due-subscriptions'),
          workspace.admin.post('/admin/jobs/update-past-due-subscriptions'),
          workspace.admin.post('/admin/jobs/generate-due-invoices'),
          workspace.pay(invoice),
          ...(round % 2 === 0
            ? [
                workspace.admin.patch(`/subscriptions/${id}/cancel`, {
                  cancelAtPeriodEnd: false,
                }),
              ]
            : []),
        ]);

        responses.forEach((r) => expect(r.status).toBeLessThan(500));
        await runAllJobs();
        const invoices = await workspace.invoices(id);
        expectNoOverlap(invoices);
        const suspensions = await prisma.subscriptionSuspension.findMany({
          where: { subscriptionId: id },
        });
        expect(suspensions.length).toBe(responses[0].status === 200 ? 1 : 0);

        if (suspensions.length === 1) {
          expect(
            invoices.filter((i) => new Date(i.periodStart) >= new Date(at)),
          ).toHaveLength(0);
          expect(['SUSPENDED', 'CANCELED']).toContain(await status(id));
        }
      }
    });
  });

  it('is limited to the admins of the tenant', async () => {
    const { id } = await subscribe(daysAgo(20));
    const [invoice] = await workspace.invoices(id);
    const at = daysAgo(1);
    const { confirmation } = (await preview(id, 'suspension', at).expect(200))
      .body as Preview;
    const other = await TestWorkspace.create(app.getHttpServer() as Server);
    const member = new E2EClient(app.getHttpServer() as Server);
    const { email } = await workspace.addMember('USER');
    await member.login({ email, password: PASSWORD });

    for (const [client, forbidden] of [
      [other.admin, 404],
      [member, 403],
    ] as const) {
      const base = `/subscriptions/${id}`;
      const body = { effectiveAt: at, confirmation };
      await client
        .get(`${base}/suspension-preview?effectiveAt=${at}`)
        .expect(forbidden);
      await client
        .get(`${base}/resumption-preview?effectiveAt=${at}`)
        .expect(forbidden);
      await client.patch(`${base}/suspend`, body).expect(forbidden);
      await client.patch(`${base}/resume`, body).expect(forbidden);
      await client
        .patch(`/invoices/${invoice.id}/regularization`, {
          resolution: 'KEPT_DUE',
          note: 'x',
        })
        .expect(forbidden);
    }

    await other.admin.get(`/subscriptions/${id}/history`).expect(404);
    await other.admin
      .get(`/invoices/${invoice.id}/regularizations`)
      .expect(404);
    await member.get('/admin/jobs/renew-due-subscriptions/preview').expect(403);
    const { customerId, productId } = await workspace.subscription(id);
    const leaked = await other.admin
      .get(
        `/subscriptions/replacement-preview?customerId=${customerId}&productId=${productId}`,
      )
      .expect(200);
    expect(leaked.body).toMatchObject({ subscriptions: [] });
    expect(await status(id)).toBe('ACTIVE');
  });

  it('gives the history of a subscription', async () => {
    const { id } = await subscribe(daysAgo(20));
    const suspendedAt = daysAgo(3);
    await suspend(id, suspendedAt);
    await resume(id, daysAgo(1));

    const res = await workspace.admin
      .get(`/subscriptions/${id}/history`)
      .expect(200);

    expect(res.body).toMatchObject({
      suspensions: [
        {
          suspendedAt,
          endReason: 'RESUMED',
          suspendNote: 'Confirmed with the operator',
        },
      ],
      events: [
        { statusBefore: 'SUSPENDED', statusAfter: 'ACTIVE' },
        {
          statusBefore: 'ACTIVE',
          statusAfter: 'SUSPENDED',
          effectiveAt: suspendedAt,
        },
        { action: 'subscription.created' },
      ],
    });
  });
});
