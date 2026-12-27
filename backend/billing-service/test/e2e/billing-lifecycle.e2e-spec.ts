import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestInvoice, TestWorkspace } from '../utils/e2e-billing';

jest.setTimeout(30_000);

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

describe('Billing lifecycle e2e', () => {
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

  async function makePastDue(
    overrides: Record<string, unknown> = {},
  ): Promise<{ id: number; customerId: number; invoice: TestInvoice }> {
    const { id, customerId } = await workspace.subscribe(
      await workspace.plan(),
      overrides,
    );
    await prisma.invoice.updateMany({
      where: { subscriptionId: id },
      data: { dueAt: new Date(Date.now() - DAY_MS) },
    });
    await workspace.runJob('mark-overdue-invoices');
    await workspace.runJob('update-past-due-subscriptions');
    expect((await workspace.subscription(id)).status).toBe('PAST_DUE');

    const [invoice] = await workspace.invoices(id);
    return { id, customerId, invoice };
  }

  async function mrr(): Promise<number> {
    const res = await workspace.admin.get('/analytics/summary').expect(200);
    return (res.body as { estimatedMrr: number }).estimatedMrr;
  }

  describe('past due recovery', () => {
    it('reactivates the subscription when its overdue invoice is paid', async () => {
      const { id, invoice } = await makePastDue();

      await workspace.pay(invoice).expect(201);

      expect((await workspace.subscription(id)).status).toBe('ACTIVE');
      expect(
        await prisma.auditLog.count({
          where: { action: 'subscription.reactivated', entityId: id },
        }),
      ).toBe(1);
    });

    it('reactivates the subscription when its overdue invoice is marked as paid', async () => {
      const { id, invoice } = await makePastDue();

      await workspace.admin.patch(`/invoices/${invoice.id}/paid`).expect(200);

      expect((await workspace.subscription(id)).status).toBe('ACTIVE');
    });

    it('stays past due while another overdue invoice is unpaid', async () => {
      const { id, invoice } = await makePastDue();
      const second = await workspace.admin
        .post('/invoices', {
          customerId: (await workspace.subscription(id)).customerId,
          subscriptionId: id,
          amountDue: 500,
          periodStart: '2030-01-01T00:00:00.000Z',
          periodEnd: '2030-02-01T00:00:00.000Z',
          dueAt: '2030-02-01T00:00:00.000Z',
        })
        .expect(201);
      const secondId = (second.body as TestInvoice).id;
      await prisma.invoice.update({
        where: { id: secondId },
        data: { status: 'OVERDUE' },
      });

      await workspace.pay(invoice).expect(201);
      expect((await workspace.subscription(id)).status).toBe('PAST_DUE');

      await workspace.admin.patch(`/invoices/${secondId}/paid`).expect(200);
      expect((await workspace.subscription(id)).status).toBe('ACTIVE');
    });

    it('closes a replaced subscription for good, once confirmed', async () => {
      const { id, customerId, invoice } = await makePastDue();
      const planId = await workspace.planToReplace(id);

      await workspace.admin
        .post('/subscriptions', { customerId, planId })
        .expect(409);
      expect((await workspace.subscription(id)).status).toBe('PAST_DUE');

      const replacement = await workspace.subscribe(planId, {
        customerId,
        replacementConfirmation: await workspace.replacementConfirmation(id),
      });
      expect((await workspace.subscription(id)).status).toBe('CANCELED');

      // Its debt is still due, and paying it changes nothing else.
      expect((await workspace.invoices(id))[0].status).toBe('OVERDUE');
      await workspace.pay(invoice).expect(201);
      await workspace.admin
        .patch(`/subscriptions/${replacement.id}/cancel`, {
          cancelAtPeriodEnd: false,
        })
        .expect(200);
      await workspace.runJob('update-past-due-subscriptions');
      await workspace.runJob('renew-due-subscriptions');

      expect((await workspace.subscription(id)).status).toBe('CANCELED');
      expect(await workspace.invoices(id)).toHaveLength(1);
    });

    it('shows the consequences of a replacement', async () => {
      const { id, customerId, invoice } = await makePastDue();
      const { productId } = await workspace.subscription(id);
      const res = await workspace.admin
        .get(
          `/subscriptions/replacement-preview?customerId=${customerId}&productId=${productId}`,
        )
        .expect(200);

      expect(res.body).toMatchObject({
        subscriptions: [
          {
            id,
            status: 'PAST_DUE',
            outstanding: [
              { currency: 'EUR', amount: invoice.amountDue, invoices: 1 },
            ],
          },
        ],
      });
    });

    it('refuses a replacement once one of its consequences changed', async () => {
      const { id, customerId } = await makePastDue({ startDate: daysAgo(40) });
      const planId = await workspace.planToReplace(id);
      const outdated = await workspace.replacementConfirmation(id);

      // The late period is billed: more is due than what was shown.
      expect(await workspace.runJob('renew-due-subscriptions')).toMatchObject({
        updated: 1,
      });
      const replace = (replacementConfirmation: string) =>
        workspace.admin.post('/subscriptions', {
          customerId,
          planId,
          replacementConfirmation,
        });

      await replace(outdated).expect(409);
      expect((await workspace.subscription(id)).status).toBe('PAST_DUE');
      await replace(await workspace.replacementConfirmation(id)).expect(201);
    });

    it('refuses a replacement once a part of the debt is paid', async () => {
      const { id, customerId, invoice } = await makePastDue({
        startDate: daysAgo(40),
      });
      await workspace.runJob('renew-due-subscriptions');
      const invoices = await workspace.invoices(id);
      const outdated = await workspace.replacementConfirmation(id);
      const later = invoices.find((i) => i.id !== invoice.id)!;
      await workspace.pay(later).expect(201);
      expect((await workspace.subscription(id)).status).toBe('PAST_DUE');

      await workspace.admin
        .post('/subscriptions', {
          customerId,
          planId: await workspace.planToReplace(id),
          replacementConfirmation: outdated,
        })
        .expect(409);
      expect((await workspace.subscription(id)).status).toBe('PAST_DUE');
    });

    it('leaves alone a subscription replaced before confirmations existed', async () => {
      const { id, customerId, invoice } = await makePastDue({
        startDate: daysAgo(40),
      });
      const replacement = await workspace.subscribe(
        await workspace.planToReplace(id),
        {
          customerId,
          replacementConfirmation: await workspace.replacementConfirmation(id),
        },
      );
      await workspace.admin
        .patch(`/subscriptions/${replacement.id}/cancel`, {
          cancelAtPeriodEnd: false,
        })
        .expect(200);
      await prisma.subscription.update({
        where: { id },
        data: {
          status: 'PAST_DUE',
          canceledAt: null,
          endedAt: null,
          // As the migration marks it.
          isReplaced: true,
        },
      });

      await workspace.pay(invoice).expect(201);
      await workspace.runJob('update-past-due-subscriptions');
      await workspace.runJob('renew-due-subscriptions');
      await workspace.runJob('generate-due-invoices');

      // Neither reactivated, billed nor closed: an admin decides.
      expect(await workspace.subscription(id)).toMatchObject({
        status: 'PAST_DUE',
        isReplaced: true,
      });
      expect(await workspace.subscription(replacement.id)).toMatchObject({
        isReplaced: false,
      });
      expect(await workspace.invoices(id)).toHaveLength(1);
      expect(await mrr()).toBe(0);
      const actions = await workspace.admin
        .get('/revenue-actions?type=REPLACED_SUBSCRIPTION')
        .expect(200);
      expect(actions.body).toMatchObject({ data: [{ entityId: id }] });
    });

    it('never resumes a suspended subscription replaced by an older version', async () => {
      const { id } = await makePastDue();
      const url = `/subscriptions/${id}`;
      const res = await workspace.admin
        .get(
          `${url}/suspension-preview?effectiveAt=${new Date().toISOString()}`,
        )
        .expect(200);
      const { confirmation, effectiveAt } = res.body as Record<string, string>;
      await workspace.admin
        .patch(`${url}/suspend`, { effectiveAt, confirmation })
        .expect(200);
      // It created the new subscription without closing this one, which the
      // migration then marked.
      const old = await prisma.subscription.update({
        where: { id },
        data: { isReplaced: true },
      });
      await prisma.subscription.create({
        data: {
          ...old,
          id: undefined,
          status: 'ACTIVE',
          isReplaced: false,
        },
      });

      expect(await workspace.subscription(id)).toMatchObject({
        status: 'SUSPENDED',
        isReplaced: true,
      });
      await workspace.admin
        .get(
          `${url}/resumption-preview?effectiveAt=${new Date().toISOString()}`,
        )
        .expect(409);
      const actions = await workspace.admin
        .get('/revenue-actions?type=REPLACED_SUBSCRIPTION')
        .expect(200);
      expect(actions.body).toMatchObject({ data: [{ entityId: id }] });

      await workspace.admin
        .patch(`${url}/cancel`, { cancelAtPeriodEnd: false })
        .expect(200);
      expect(await workspace.subscription(id)).toMatchObject({
        status: 'CANCELED',
        isReplaced: false,
      });
    });

    it('never reactivates a subscription replaced at the same moment', async () => {
      for (let round = 0; round < 6; round += 1) {
        const { id, customerId, invoice } = await makePastDue();
        const planId = await workspace.planToReplace(id);
        const replacementConfirmation =
          await workspace.replacementConfirmation(id);

        const [, replacement] = await Promise.all([
          workspace.pay(invoice).expect(201),
          workspace.admin.post('/subscriptions', {
            customerId,
            planId,
            replacementConfirmation,
          }),
        ]);

        expect([201, 409]).toContain(replacement.status);
        expect((await workspace.subscription(id)).status).toBe(
          replacement.status === 201 ? 'CANCELED' : 'ACTIVE',
        );
      }
    });

    it('ends, instead of reactivating, a past due subscription set not to renew', async () => {
      const { id, invoice } = await makePastDue({
        startDate: daysAgo(40),
        cancelAtPeriodEnd: true,
      });

      await workspace.pay(invoice).expect(201);
      expect((await workspace.subscription(id)).status).not.toBe('ACTIVE');

      await workspace.runJob('expire-ended-subscriptions');
      expect((await workspace.subscription(id)).status).toBe('EXPIRED');
    });

    it('repairs with the past due job a subscription that was already settled', async () => {
      const { id, invoice } = await makePastDue();
      await prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: 'PAID', amountPaid: invoice.amountDue },
      });

      expect(
        await workspace.runJob('update-past-due-subscriptions'),
      ).toMatchObject({
        status: 'SUCCEEDED',
        scanned: 1,
        updated: 1,
        skipped: 0,
        failed: 0,
      });
      expect((await workspace.subscription(id)).status).toBe('ACTIVE');
    });
  });

  it('expires a subscription set not to renew and removes it from the MRR', async () => {
    const created = await workspace.subscribe(await workspace.plan(), {
      startDate: daysAgo(40),
      cancelAtPeriodEnd: true,
    });
    expect(await mrr()).toBe(1000);

    expect(await workspace.runJob('expire-ended-subscriptions')).toMatchObject({
      updated: 1,
    });

    const expired = await workspace.subscription(created.id);
    expect(expired.status).toBe('EXPIRED');
    expect(expired.endedAt).toBe(created.currentPeriodEnd);
    expect(await mrr()).toBe(0);
  });

  describe('renewal', () => {
    it('keeps billing a past due subscription, whose service is maintained', async () => {
      const { id } = await makePastDue({ startDate: daysAgo(40) });
      expect(await mrr()).toBe(1000);

      await workspace.runJob('renew-due-subscriptions');

      expect((await workspace.subscription(id)).status).toBe('PAST_DUE');
      expect(await workspace.invoices(id)).toHaveLength(2);
    });

    it('does not catch up on several periods without a reviewed dry run', async () => {
      const { id } = await workspace.subscribe(await workspace.plan(), {
        startDate: daysAgo(75),
      });

      expect(await workspace.runJob('renew-due-subscriptions')).toMatchObject({
        updated: 0,
        skipped: 1,
      });
      const preview = await workspace.admin
        .get('/admin/jobs/renew-due-subscriptions/preview')
        .expect(200);
      expect(preview.body).toMatchObject({
        items: [{ subscriptionId: id, isCatchUp: true, hasMore: false }],
        totals: [{ currency: 'EUR', amount: 2000, invoices: 2 }],
      });
      await workspace.admin
        .post('/admin/jobs/renew-due-subscriptions', {
          catchUpConfirmation: 'outdated',
        })
        .expect(409);
      expect(await workspace.invoices(id)).toHaveLength(1);

      expect(await workspace.catchUp()).toMatchObject({ updated: 1 });
      expect(await workspace.invoices(id)).toHaveLength(3);
    });

    it('bills every missed period in a single run', async () => {
      const { id } = await workspace.subscribe(
        await workspace.plan({ interval: 'DAY', intervalCount: 10 }),
        { startDate: daysAgo(45) },
      );

      expect(await workspace.catchUp()).toMatchObject({
        updated: 1,
      });

      const invoices = await workspace.invoices(id);
      expect(invoices).toHaveLength(5);
      invoices.slice(1).forEach((invoice, index) => {
        expect(invoice.periodStart).toBe(invoices[index].periodEnd);
      });
      expect(
        new Date((await workspace.subscription(id)).currentPeriodEnd).getTime(),
      ).toBeGreaterThan(Date.now());
    });

    it('bills each period once when several runs overlap', async () => {
      const planId = await workspace.plan({
        interval: 'DAY',
        intervalCount: 10,
      });
      const { id } = await workspace.subscribe(planId, {
        startDate: daysAgo(45),
      });

      // A run can be refused when another one changed what was previewed.
      const preview = await workspace.admin
        .get('/admin/jobs/renew-due-subscriptions/preview')
        .expect(200);
      const { confirmation } = preview.body as { confirmation: string };
      const runs = await Promise.all(
        [1, 2, 3, 4].map(() =>
          workspace.admin.post('/admin/jobs/renew-due-subscriptions', {
            catchUpConfirmation: confirmation,
          }),
        ),
      );
      runs.forEach(({ status }) => expect([201, 409]).toContain(status));
      expect(runs.some(({ status }) => status === 201)).toBe(true);

      const invoices = await workspace.invoices(id);
      expect(invoices).toHaveLength(5);
      expect(new Set(invoices.map((i) => i.invoiceNumber)).size).toBe(5);
    });

    it('accepts simultaneous runs without a confirmation, and bills once', async () => {
      const { id } = await workspace.subscribe(await workspace.plan(), {
        startDate: daysAgo(40),
      });

      const runs = await Promise.all(
        [1, 2, 3, 4].map(() => workspace.runJob('renew-due-subscriptions')),
      );

      expect(runs.reduce((sum, { updated }) => sum + updated, 0)).toBe(1);
      const invoices = await workspace.invoices(id);
      expect(invoices).toHaveLength(2);
      expect(invoices[1].periodStart).toBe(invoices[0].periodEnd);
    });

    it('limits the periods billed per run and continues at the next one', async () => {
      const { id } = await workspace.subscribe(
        await workspace.plan({ interval: 'DAY' }),
        { startDate: daysAgo(20) },
      );

      await workspace.catchUp();
      expect(await workspace.invoices(id)).toHaveLength(13);

      await workspace.catchUp();
      expect(await workspace.invoices(id)).toHaveLength(21);
    });

    it('returns to the original billing day after a short month', async () => {
      const { id } = await workspace.subscribe(await workspace.plan(), {
        startDate: '2026-01-31T00:00:00.000Z',
      });

      await workspace.catchUp();

      const ends = (await workspace.invoices(id)).map((i) =>
        i.periodEnd.slice(0, 10),
      );
      expect(ends.slice(0, 4)).toEqual([
        '2026-02-28',
        '2026-03-31',
        '2026-04-30',
        '2026-05-31',
      ]);
    });
  });

  it('keeps processing the other subscriptions when one fails', async () => {
    const planId = await workspace.plan();
    const failing = await workspace.subscribe(planId, {
      startDate: daysAgo(50),
    });
    const healthy = await workspace.subscribe(planId, {
      startDate: daysAgo(40),
    });
    // Its next period ends at a date that does not exist.
    await prisma.subscription.update({
      where: { id: failing.id },
      data: { intervalCountSnapshot: 2_147_483_647 },
    });

    expect(await workspace.runJob('renew-due-subscriptions')).toMatchObject({
      status: 'FAILED',
      scanned: 2,
      updated: 1,
      skipped: 0,
      failed: 1,
    });
    expect(await workspace.invoices(failing.id)).toHaveLength(1);
    expect(await workspace.invoices(healthy.id)).toHaveLength(2);
  });

  describe('payment terms', () => {
    it('uses the payment terms of the tenant for the due date', async () => {
      await workspace.admin
        .put('/tenant-settings', {
          companyName: 'Workspace',
          billingEmail: 'billing@example.com',
          addressLine1: '1 Main Street',
          city: 'Paris',
          postalCode: '75001',
          country: 'France',
          defaultCurrency: 'EUR',
          paymentTerms: 45,
        })
        .expect(200);
      const { id } = await workspace.subscribe(await workspace.plan());

      const [invoice] = await workspace.invoices(id);

      expect(
        new Date(invoice.dueAt).getTime() -
          new Date(invoice.issuedAt).getTime(),
      ).toBe(45 * DAY_MS);
    });
  });

  describe('trial', () => {
    it('does not bill the trial nor count it in the MRR', async () => {
      const created = await workspace.subscribe(
        await workspace.plan({ trialDays: 14 }),
      );

      expect(created.trialEnd).toBe(created.currentPeriodEnd);
      expect(
        new Date(created.currentPeriodEnd).getTime() -
          new Date(created.currentPeriodStart).getTime(),
      ).toBe(14 * DAY_MS);

      await workspace.runJob('generate-due-invoices');
      expect(await workspace.invoices(created.id)).toHaveLength(0);
      expect(await mrr()).toBe(0);
    });

    it('refuses a manual invoice for the trial, but not after it', async () => {
      const trial = await workspace.subscribe(
        await workspace.plan({ trialDays: 14 }),
      );
      const invoiceFor = (periodStart: string, periodEnd: string) =>
        workspace.admin.post('/invoices', {
          customerId: trial.customerId,
          subscriptionId: trial.id,
          amountDue: 1000,
          periodStart,
          periodEnd,
          dueAt: periodEnd,
        });
      const trialEnd = trial.currentPeriodEnd;
      const later = new Date(
        new Date(trialEnd).getTime() + 30 * DAY_MS,
      ).toISOString();

      await invoiceFor(trial.currentPeriodStart, trialEnd).expect(400);
      await invoiceFor(trial.currentPeriodStart, later).expect(400);
      expect(await workspace.invoices(trial.id)).toHaveLength(0);

      // The dashboard sends whole days: the last day of the trial is accepted.
      await invoiceFor(`${trialEnd.slice(0, 10)}T00:00:00.000Z`, later).expect(
        201,
      );
    });

    it('bills the first paid period from the end of the trial', async () => {
      const created = await workspace.subscribe(
        await workspace.plan({ trialDays: 14 }),
        { startDate: daysAgo(15) },
      );

      await workspace.runJob('renew-due-subscriptions');

      const invoices = await workspace.invoices(created.id);
      expect(invoices).toHaveLength(1);
      expect(invoices[0].periodStart).toBe(created.trialEnd);
      expect(await mrr()).toBe(1000);
    });

    it('never bills a trial that was set not to renew', async () => {
      const created = await workspace.subscribe(
        await workspace.plan({ trialDays: 14 }),
        { startDate: daysAgo(15), cancelAtPeriodEnd: true },
      );

      for (const job of [
        'expire-ended-subscriptions',
        'renew-due-subscriptions',
        'generate-due-invoices',
      ]) {
        await workspace.runJob(job);
      }

      expect((await workspace.subscription(created.id)).status).toBe('EXPIRED');
      expect(await workspace.invoices(created.id)).toHaveLength(0);
    });
  });
});
