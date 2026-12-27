import type { Offer } from '@prisma/client';
import type { WorkspacePlanResponse } from '../../src/workspace-plan/workspace-plan.service';
import { TrialNoticesService } from '../../src/workspace-plan/trial-notices.service';
import { DAY_MS, PASSWORD, TestWorkspace } from '../utils/e2e-billing';
import { E2EClient } from '../utils/e2e-client';
import { runScheduledJobs } from '../utils/e2e-jobs';
import { Mailbox } from '../utils/e2e-mailbox';
import {
  createOffer,
  createStaff,
  hideOffers,
  tenantIdOf,
} from '../utils/e2e-platform';
import { signUp, uniqueEmail, verifyWithoutEmail } from '../utils/e2e-signup';
import { StripeTestApp } from '../utils/e2e-stripe';
import { waitFor } from '../utils/e2e-wait';

/** Against the simulator, which is not Stripe. */
// The schedule runs the jobs of every company of the test database.
jest.setTimeout(30_000);

describe('Workspace plans e2e', () => {
  let test: StripeTestApp;
  let staff: E2EClient;
  let starter: Offer;
  let business: Offer;

  beforeAll(async () => {
    test = await StripeTestApp.start();
    await hideOffers(test.prisma);
    ({ client: staff } = await createStaff(test.server, test.prisma));
    starter = await createOffer(staff, {
      stripePriceId: test.stripe.addPrice(2900).id,
      maxCustomers: 2,
      maxMembers: 2,
    });
    business = await createOffer(staff, {
      name: 'Business',
      position: 1,
      stripePriceId: test.stripe.addPrice(7900).id,
    });
  });

  afterAll(async () => {
    await hideOffers(test.prisma);
    await test.stop();
  });

  async function planOf(client: E2EClient): Promise<WorkspacePlanResponse> {
    const res = await client.get('/workspace/plan').expect(200);
    return res.body as WorkspacePlanResponse;
  }

  async function checkout(client: E2EClient, offerId: number) {
    const res = await client
      .post('/workspace/plan/checkout', { offerId })
      .expect(200);
    return (res.body as { url: string }).url.split('/').pop()!;
  }

  /** A company that pays for RevenueOps. */
  async function subscribed(offer = starter) {
    const workspace = await TestWorkspace.create(test.server);
    await test.stripe.pay(await checkout(workspace.admin, offer.id));
    await test.deliverAll();
    const tenantId = await tenantIdOf(test.prisma, workspace.email);
    const plan = await test.prisma.workspacePlan.findUniqueOrThrow({
      where: { tenantId },
    });

    return { ...plan, workspace, subscriptionId: plan.stripeSubscriptionId! };
  }

  const endTrial = async (workspace: TestWorkspace) =>
    test.prisma.workspacePlan.update({
      where: { tenantId: await tenantIdOf(test.prisma, workspace.email) },
      data: { trialEndsAt: new Date(Date.now() - 1000) },
    });

  describe('trial', () => {
    it('starts with the offer that was chosen, or the first one', async () => {
      const chosen = await signUp(test.server, { offer: business.code });
      const unknown = await signUp(test.server, { offer: 'gone' });
      const client = new E2EClient(test.server);
      client.useToken(chosen.accessToken);
      const plan = await planOf(client);

      expect(plan).toMatchObject({
        status: 'TRIALING',
        isReadOnly: false,
        reason: 'TRIAL_ENDED',
        offer: { id: business.id, name: 'Business', amount: 7900 },
        canSubscribe: true,
        canManage: false,
        hasSubscription: false,
        usage: { customers: 0, members: 1 },
      });
      expect(plan.offers.map(({ id }) => id)).toEqual([
        starter.id,
        business.id,
      ]);
      const days =
        (new Date(plan.trialEndsAt!).getTime() - Date.now()) / DAY_MS;
      expect(days).toBeCloseTo(14, 2);

      client.useToken(unknown.accessToken);
      expect((await planOf(client)).offer?.id).toBe(starter.id);
    });

    it('becomes read-only at its end, and loses nothing', async () => {
      const workspace = await TestWorkspace.create(test.server);
      const { customerId, id } = await workspace.subscribe(
        await workspace.plan(),
      );
      const member = await workspace.addMember('USER');
      await endTrial(workspace);

      const refused = await workspace.admin
        .post('/products', { name: 'New' })
        .expect(402);
      expect(refused.body).toMatchObject({
        message: 'This workspace is read-only until its subscription is paid',
      });
      await workspace.admin
        .patch(`/customers/${customerId}`, { name: 'New' })
        .expect(402);

      // Reading, exporting, leaving and protecting the workspace.
      expect(await workspace.invoices(id)).toHaveLength(1);
      await workspace.admin.get('/exports/workspace').expect(200);
      await workspace.admin.patch('/account', { name: 'Me' }).expect(200);
      await workspace.admin.delete(`/team/members/${member.id}`).expect(204);
      expect(await planOf(workspace.admin)).toMatchObject({
        isReadOnly: true,
        reason: 'TRIAL_ENDED',
      });

      // And paying opens it again.
      await test.stripe.pay(await checkout(workspace.admin, starter.id));
      await test.deliverAll();
      await workspace.admin.post('/products', { name: 'New' }).expect(201);
    });

    it('stops the scheduled billing, not the follow-up of the debts', async () => {
      const [ended, active] = await Promise.all(
        [1, 2].map(async () => {
          const workspace = await TestWorkspace.create(test.server);
          await workspace.subscribe(await workspace.plan());
          return workspace;
        }),
      );
      await endTrial(ended);
      await runScheduledJobs(test.app);
      const jobsOf = async ({ email }: TestWorkspace) =>
        (
          await test.prisma.jobRun.findMany({
            where: { tenantId: await tenantIdOf(test.prisma, email) },
            orderBy: { id: 'asc' },
          })
        ).map(({ job }) => job);

      expect(await jobsOf(ended)).toEqual([
        'collect-payments',
        'mark-overdue-invoices',
        'update-past-due-subscriptions',
        'expire-ended-subscriptions',
        // The law goes on asking for the electronic invoices.
        'exchange-e-invoices',
        'record-mrr',
      ]);
      expect(await jobsOf(active)).toHaveLength(10);
    });

    it('warns the owner once, three days before', async () => {
      process.env.EMAIL_MODE = 'resend';
      const mailbox = new Mailbox(test.app);

      try {
        const { email } = await signUp(test.server);
        await verifyWithoutEmail(test.prisma, email);
        const notices = test.app.get(TrialNoticesService);
        const about = () =>
          mailbox.to(email).filter(({ subject }) => subject.includes('essai'));
        await notices.send(new Date(Date.now() + 10 * DAY_MS));
        expect(about()).toHaveLength(0);
        const later = new Date(Date.now() + 12 * DAY_MS);
        await Promise.all([notices.send(later), notices.send(later)]);
        await waitFor(() => expect(about()).toHaveLength(1));
        await notices.send(later);

        expect(about()).toHaveLength(1);
        expect(about()[0].text).toContain('/settings/plan');
      } finally {
        process.env.EMAIL_MODE = 'noop';
      }
    });
  });

  describe('limits', () => {
    it('stops at the number of customers, also for requests at once', async () => {
      const workspace = await TestWorkspace.create(test.server);
      const results = await Promise.all(
        [1, 2, 3, 4].map((n) =>
          workspace.admin.post('/customers', {
            name: `C${n}`,
            email: uniqueEmail('limit'),
          }),
        ),
      );

      expect(results.map(({ status }) => status).sort()).toEqual([
        201, 201, 409, 409,
      ]);
      const refused = results.find(({ status }) => status === 409);
      expect(refused!.body).toMatchObject({
        message: 'Your offer includes 2 customers at most',
      });
    });

    it('counts the members and the invitations together', async () => {
      const workspace = await TestWorkspace.create(test.server);
      await verifyWithoutEmail(test.prisma, workspace.email);
      const invite = () =>
        workspace.admin.post('/team/invitations', {
          email: uniqueEmail('limit'),
          role: 'USER',
        });
      await invite().expect(201);
      await invite().expect(409);
      await workspace.admin
        .post('/team/members', {
          email: uniqueEmail('limit'),
          password: PASSWORD,
          role: 'USER',
        })
        .expect(409);
    });

    it('imports all the customers of a file or none', async () => {
      const workspace = await TestWorkspace.create(test.server);
      const lines = [1, 2, 3].map((n) => `C${n},${uniqueEmail('import')}`);
      const res = await workspace.admin
        .post('/customers/import?dryRun=false')
        .attach(
          'file',
          Buffer.from(['name,email', ...lines].join('\n')),
          'a.csv',
        );

      expect(res.status).toBe(409);
      expect((await planOf(workspace.admin)).usage.customers).toBe(0);
    });
  });

  describe('subscription', () => {
    it('keeps the days of the trial that remain', async () => {
      const workspace = await TestWorkspace.create(test.server);
      const { trialEndsAt } = await planOf(workspace.admin);
      await test.stripe.pay(await checkout(workspace.admin, business.id));
      await test.deliverAll();
      const plan = await planOf(workspace.admin);

      expect(plan).toMatchObject({
        status: 'TRIALING',
        hasSubscription: true,
        canSubscribe: false,
        canManage: true,
        // Stripe collects the first payment: nothing stops at that time.
        reason: null,
        offer: { id: business.id },
      });
      expect(
        Math.abs(
          new Date(plan.trialEndsAt!).getTime() -
            new Date(trialEndsAt!).getTime(),
        ),
      ).toBeLessThan(1000);
    });

    it('is asked on the account of RevenueOps, never on that of a company', async () => {
      // The jobs of another test also ask for other companies.
      const before = test.stripe.calls.length;
      const { workspace } = await subscribed();
      const calls = test.stripe.calls
        .slice(before)
        .filter(({ path }) => /^(subscriptions|checkout|customers)/.test(path));

      expect(calls.length).toBeGreaterThan(0);
      expect(calls.every(({ account }) => account === undefined)).toBe(true);
      // And its events are not the business of the other endpoint.
      const event = await test.stripe.emit(
        'customer.subscription.updated',
        test.stripe.subscriptionsOf(
          (
            await test.prisma.workspacePlan.findFirstOrThrow({
              where: {
                tenantId: await tenantIdOf(test.prisma, workspace.email),
              },
            })
          ).stripeCustomerId!,
        )[0].id,
      );
      await test.deliver(event, test.stripe.platformWebhookSecret).expect(400);
      await test.deliverPlatform(event, test.stripe.webhookSecret).expect(400);
      test.stripe.events.length = 0;
    });

    it('never makes two subscriptions', async () => {
      const workspace = await TestWorkspace.create(test.server);
      const first = await checkout(workspace.admin, starter.id);
      const second = await checkout(workspace.admin, business.id);
      await expect(test.stripe.pay(first)).rejects.toThrow('expired');
      await test.stripe.pay(second);
      // The events are late: Stripe is asked.
      const res = await workspace.admin
        .post('/workspace/plan/checkout', { offerId: starter.id })
        .expect(409);
      expect(res.body).toMatchObject({
        message: 'This workspace already has a subscription: change it instead',
      });
      await test.deliverAll();
      expect((await planOf(workspace.admin)).offer?.id).toBe(business.id);
    });

    it('leaves 14 days to pay, then becomes read-only, then recovers', async () => {
      const { subscriptionId, tenantId, workspace } = await subscribed();
      await test.stripe.updateSubscription(subscriptionId, {
        status: 'past_due',
      });
      await test.deliverAll();
      expect(await planOf(workspace.admin)).toMatchObject({
        status: 'PAST_DUE',
        isReadOnly: false,
        reason: 'UNPAID',
      });
      await workspace.product();

      await test.prisma.workspacePlan.update({
        where: { tenantId },
        data: { pastDueSince: new Date(Date.now() - 15 * DAY_MS) },
      });
      // Another event does not start the 14 days again.
      await test.stripe.updateSubscription(subscriptionId, {
        status: 'unpaid',
      });
      await test.deliverAll();
      await workspace.admin.post('/products', { name: 'New' }).expect(402);
      await workspace.admin.post('/workspace/plan/portal').expect(200);

      await test.stripe.updateSubscription(subscriptionId, {
        status: 'active',
      });
      await test.deliverAll();
      await workspace.product();
    });

    it('changes the offer, ends on the date chosen, and can start again', async () => {
      const { subscriptionId, workspace } = await subscribed();
      const subscription = test.stripe.get(subscriptionId);
      const [item] = (subscription.items as { data: Record<string, unknown>[] })
        .data;
      item.price = { id: business.stripePriceId };
      const end = Math.floor(Date.now() / 1000) + 3600;
      await test.stripe.updateSubscription(subscriptionId, {
        cancel_at: end,
      });
      await test.deliverAll();
      expect(await planOf(workspace.admin)).toMatchObject({
        offer: { id: business.id },
        endsAt: new Date(end * 1000).toISOString(),
        isReadOnly: false,
      });

      await test.stripe.updateSubscription(subscriptionId, {
        status: 'canceled',
      });
      await test.deliverAll();
      expect(await planOf(workspace.admin)).toMatchObject({
        status: 'ENDED',
        isReadOnly: true,
        reason: 'ENDED',
        canSubscribe: true,
        // The past invoices.
        canManage: true,
      });
      await test.stripe.pay(await checkout(workspace.admin, starter.id));
      await test.deliverAll();
      expect(await planOf(workspace.admin)).toMatchObject({
        status: 'ACTIVE',
        isReadOnly: false,
        endsAt: null,
      });
    });

    it('gives the same result with repeated events in the wrong order', async () => {
      const { subscriptionId, tenantId, workspace } = await subscribed();
      await test.stripe.updateSubscription(subscriptionId, {
        status: 'past_due',
      });
      await test.stripe.updateSubscription(subscriptionId, {
        status: 'active',
      });
      const events = test.stripe.events.splice(0).reverse();

      for (const event of [...events, ...events]) {
        await test.deliverPlatform(event).expect(200);
      }

      expect((await planOf(workspace.admin)).status).toBe('ACTIVE');
      expect(
        await test.prisma.auditLog.count({
          where: { tenantId, action: 'workspace.plan_changed' },
        }),
      ).toBe(1);
    });

    it('is told to try again when Stripe does not answer', async () => {
      const { subscriptionId, workspace } = await subscribed();
      await test.stripe.updateSubscription(subscriptionId, {
        status: 'canceled',
      });
      const [event] = test.stripe.events.splice(0);
      test.stripe.failures.set('GET subscriptions', 'refuse');
      await test.deliverPlatform(event).expect(500);
      expect((await planOf(workspace.admin)).status).not.toBe('ENDED');
      test.stripe.failures.clear();
      await test.deliverPlatform(event).expect(200);
      expect((await planOf(workspace.admin)).status).toBe('ENDED');
    });

    it('is for the owner', async () => {
      const workspace = await TestWorkspace.create(test.server);
      const { email } = await workspace.addMember('ADMIN');
      const admin = await workspace.loginAs(email);

      for (const [path, body] of [
        ['/workspace/plan/checkout', { offerId: starter.id }],
        ['/workspace/plan/portal', undefined],
        ['/workspace/plan/refresh', undefined],
      ] as const) {
        const res = await admin.post(path, body).expect(403);
        expect(res.body).toMatchObject({
          message: 'Only the owner of the workspace can do it',
        });
      }

      expect(await planOf(admin)).toMatchObject({
        canSubscribe: false,
        canManage: false,
      });
    });

    it('ends at Stripe before the workspace closes', async () => {
      const { subscriptionId, tenantId, workspace } = await subscribed();
      const settings = await test.prisma.tenantSettings.findUniqueOrThrow({
        where: { tenantId },
      });
      const close = () =>
        workspace.admin.post('/workspace/close', {
          companyName: settings.companyName,
          currentPassword: PASSWORD,
        });
      test.stripe.failures.set(
        `DELETE subscriptions/${subscriptionId}`,
        'refuse',
      );
      await close().expect(409);
      expect(
        (
          await test.prisma.tenant.findUniqueOrThrow({
            where: { id: tenantId },
          })
        ).closedAt,
      ).toBeNull();
      test.stripe.failures.clear();
      await close().expect(204);

      expect(test.stripe.get(subscriptionId).status).toBe('canceled');
      expect(
        (
          await test.prisma.workspacePlan.findUniqueOrThrow({
            where: { tenantId },
          })
        ).status,
      ).toBe('ENDED');
    });
  });
});
