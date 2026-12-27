import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestSubscription, TestWorkspace } from '../utils/e2e-billing';

jest.setTimeout(60_000);

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

/** One live subscription per company, customer and product. */
describe('Subscription contracts e2e', () => {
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

  afterAll(async () => {
    await app.close();
  });

  const setStatus = (id: number, status: TestSubscription['status']) =>
    prisma.subscription.update({ where: { id }, data: { status } });

  async function copyInDatabase(
    id: number,
    changes: { status: TestSubscription['status']; isReplaced?: boolean },
  ): Promise<number> {
    const source = await prisma.subscription.findUniqueOrThrow({
      where: { id },
    });
    const copy = await prisma.subscription.create({
      data: { ...source, ...changes, id: undefined },
    });

    return copy.id;
  }

  /** Two live subscriptions to one product, as the migration leaves them. */
  async function createDuplicate(): Promise<{
    kept: TestSubscription;
    replacedId: number;
  }> {
    const kept = await workspace.subscribe(await workspace.plan(), {
      startDate: daysAgo(20),
    });

    return {
      kept,
      replacedId: await copyInDatabase(kept.id, {
        status: 'PAST_DUE',
        isReplaced: true,
      }),
    };
  }

  describe('several products', () => {
    it('gives a customer one subscription to each product', async () => {
      const first = await workspace.subscribe(await workspace.plan());
      const { customerId } = first;
      const second = await workspace.subscribe(await workspace.plan(), {
        customerId,
      });

      expect(second.productId).not.toBe(first.productId);
      expect(await workspace.invoices(first.id)).toHaveLength(1);
      expect(await workspace.invoices(second.id)).toHaveLength(1);
      const analytics = await workspace.admin
        .get('/analytics/summary')
        .expect(200);
      expect(analytics.body).toMatchObject({
        activeSubscriptions: 2,
        estimatedMrr: 2000,
      });
    });

    it.each(['PAST_DUE', 'SUSPENDED'] as const)(
      'leaves a %s subscription to another product alone',
      async (status) => {
        const late = await workspace.subscribe(await workspace.plan());
        await setStatus(late.id, status);

        await workspace.subscribe(await workspace.plan(), {
          customerId: late.customerId,
        });

        expect(await workspace.subscription(late.id)).toMatchObject({
          status,
          isReplaced: false,
        });
      },
    );

    it('renews each of them', async () => {
      const first = await workspace.subscribe(await workspace.plan(), {
        startDate: daysAgo(35),
      });
      const second = await workspace.subscribe(await workspace.plan(), {
        customerId: first.customerId,
        startDate: daysAgo(35),
      });

      expect(await workspace.runJob('renew-due-subscriptions')).toMatchObject({
        updated: 2,
      });
      expect(await workspace.invoices(first.id)).toHaveLength(2);
      expect(await workspace.invoices(second.id)).toHaveLength(2);
    });
  });

  describe('one product', () => {
    it('refuses a second active subscription, whatever the plan', async () => {
      const { id, customerId } = await workspace.subscribe(
        await workspace.plan(),
      );

      const res = await workspace.admin
        .post('/subscriptions', {
          customerId,
          planId: await workspace.planToReplace(id),
        })
        .expect(409);
      expect(res.body).toMatchObject({
        message: 'Customer already has an active subscription to this product',
      });
    });

    it('accepts a new one once the previous one has ended', async () => {
      const { id, customerId } = await workspace.subscribe(
        await workspace.plan(),
      );
      await workspace.admin
        .patch(`/subscriptions/${id}/cancel`, { cancelAtPeriodEnd: false })
        .expect(200);

      await workspace.subscribe(await workspace.planToReplace(id), {
        customerId,
      });
    });

    it('creates only one of several simultaneous subscriptions', async () => {
      const customerId = await workspace.customer();
      const productId = await workspace.product();
      const plans = await Promise.all(
        [1, 2, 3, 4].map(() => workspace.plan({ productId })),
      );

      const results = await Promise.all(
        plans.map((planId) =>
          workspace.admin.post('/subscriptions', { customerId, planId }),
        ),
      );

      expect(results.map(({ status }) => status).sort()).toEqual([
        201, 409, 409, 409,
      ]);
    });

    it.each(['ACTIVE', 'PAST_DUE', 'SUSPENDED'] as const)(
      'is protected by the database against a second %s one',
      async (status) => {
        const { id } = await workspace.subscribe(await workspace.plan());

        await expect(copyInDatabase(id, { status })).rejects.toMatchObject({
          code: 'P2002',
        });
      },
    );

    it('always records the product of the plan', async () => {
      const { id, productId } = await workspace.subscribe(
        await workspace.plan(),
      );
      const other = await workspace.product();

      await prisma.subscription.update({
        where: { id },
        data: { productId: other },
      });

      expect((await workspace.subscription(id)).productId).toBe(productId);
    });
  });

  describe('older duplicates', () => {
    it('are neither billed nor counted, and wait for a decision', async () => {
      const { kept, replacedId } = await createDuplicate();
      await workspace.runJob('generate-due-invoices');
      await workspace.runJob('update-past-due-subscriptions');

      expect(await workspace.subscription(replacedId)).toMatchObject({
        status: 'PAST_DUE',
        isReplaced: true,
      });
      expect(await workspace.invoices(replacedId)).toHaveLength(0);
      const actions = await workspace.admin
        .get('/revenue-actions?type=REPLACED_SUBSCRIPTION')
        .expect(200);
      expect(actions.body).toMatchObject({
        total: 1,
        data: [{ entityId: replacedId }],
      });
      expect(await workspace.subscription(kept.id)).toMatchObject({
        status: 'ACTIVE',
        isReplaced: false,
      });
    });

    it('can be kept only once the other one is canceled', async () => {
      const { kept, replacedId } = await createDuplicate();
      const keep = () =>
        workspace.admin.patch(`/subscriptions/${replacedId}/keep`);

      const refused = await keep().expect(409);
      expect((refused.body as { message: string }).message).toContain(
        `#${kept.id}`,
      );

      await workspace.admin
        .patch(`/subscriptions/${kept.id}/cancel`, { cancelAtPeriodEnd: false })
        .expect(200);
      expect((await keep().expect(200)).body).toMatchObject({
        status: 'PAST_DUE',
        isReplaced: false,
      });
      await keep().expect(200);

      expect(
        await prisma.auditLog.count({
          where: { action: 'subscription.kept', entityId: replacedId },
        }),
      ).toBe(1);
      await workspace.runJob('generate-due-invoices');
      expect(await workspace.invoices(replacedId)).toHaveLength(1);
    });

    it('can be kept next to a subscription to another product', async () => {
      const { id, customerId } = await workspace.subscribe(
        await workspace.plan(),
      );
      await workspace.subscribe(await workspace.plan(), { customerId });
      await prisma.subscription.update({
        where: { id },
        data: { status: 'PAST_DUE', isReplaced: true },
      });

      await workspace.admin.patch(`/subscriptions/${id}/keep`).expect(200);
    });

    it('keeps one of two duplicates, when both are kept at once', async () => {
      const { kept, replacedId } = await createDuplicate();
      const otherId = await copyInDatabase(kept.id, {
        status: 'SUSPENDED',
        isReplaced: true,
      });
      await workspace.admin
        .patch(`/subscriptions/${kept.id}/cancel`, { cancelAtPeriodEnd: false })
        .expect(200);

      const results = await Promise.all(
        [replacedId, otherId].map((id) =>
          workspace.admin.patch(`/subscriptions/${id}/keep`),
        ),
      );

      expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    });

    it('are decided by an admin of the company only', async () => {
      const { replacedId } = await createDuplicate();
      const { email } = await workspace.addMember('USER');
      const member = await workspace.loginAs(email);
      const other = await TestWorkspace.create(app.getHttpServer() as Server);

      await member.patch(`/subscriptions/${replacedId}/keep`).expect(403);
      await other.admin.patch(`/subscriptions/${replacedId}/keep`).expect(404);
      expect((await workspace.subscription(replacedId)).isReplaced).toBe(true);
    });

    it('cannot be kept once ended', async () => {
      const { replacedId } = await createDuplicate();
      await workspace.admin
        .patch(`/subscriptions/${replacedId}/cancel`, {
          cancelAtPeriodEnd: false,
        })
        .expect(200);

      await workspace.admin
        .patch(`/subscriptions/${replacedId}/keep`)
        .expect(409);
    });
  });

  describe('delay of the suspension decision', () => {
    async function actionType(): Promise<string> {
      const res = await workspace.admin
        .get('/revenue-actions?severity=HIGH')
        .expect(200);
      const { data } = res.body as {
        data: { entityType: string; type: string }[];
      };

      return data.find(({ entityType }) => entityType === 'subscription')!.type;
    }

    it('follows the settings of the company', async () => {
      const { id } = await workspace.subscribe(await workspace.plan());
      await prisma.invoice.updateMany({
        where: { subscriptionId: id },
        data: { dueAt: daysAgo(10) },
      });
      await workspace.runJob('mark-overdue-invoices');
      await workspace.runJob('update-past-due-subscriptions');
      expect(await actionType()).toBe('PAST_DUE_SUBSCRIPTION');

      const settings = await workspace.admin
        .get('/tenant-settings')
        .expect(200);
      expect(settings.body).toMatchObject({ suspensionDecisionDays: 15 });
      const save = (suspensionDecisionDays?: number) =>
        workspace.admin.put('/tenant-settings', {
          companyName: 'Company',
          billingEmail: 'billing@example.com',
          addressLine1: '1 rue de Paris',
          city: 'Paris',
          postalCode: '75001',
          country: 'France',
          defaultCurrency: 'EUR',
          paymentTerms: 30,
          suspensionDecisionDays,
        });

      await save(7).expect(200);
      expect(await actionType()).toBe('SUSPENSION_DECISION');

      // An older dashboard does not send it: the choice stays.
      await save(undefined).expect(200);
      expect(await actionType()).toBe('SUSPENSION_DECISION');

      await save(0).expect(400);
      await save(366).expect(400);
      expect((await workspace.subscription(id)).status).toBe('PAST_DUE');
    });
  });
});
