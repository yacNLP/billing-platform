import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { SubscriptionBillingService } from '../../src/subscriptions/subscription-billing.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestSubscription, TestWorkspace } from '../utils/e2e-billing';

jest.setTimeout(60_000);

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

const TEN_DAYS = { interval: 'DAY', intervalCount: 10 };
const RENEWALS = '/admin/jobs/renew-due-subscriptions';

type Period = { periodStart: string; periodEnd: string };

type RenewalPreview = {
  confirmation: string;
  items: {
    subscriptionId: number;
    invoices: (Period & { amount: number; currency: string })[];
  }[];
};

describe('Billing previews e2e', () => {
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

  /** Everything that is stored for the tenant. */
  async function snapshot(tenantId: number): Promise<string> {
    const where = { tenantId };
    const orderBy = { id: 'asc' } as const;

    return JSON.stringify([
      await prisma.customer.findMany({ where, orderBy }),
      await prisma.plan.findMany({ where, orderBy }),
      await prisma.subscription.findMany({ where, orderBy }),
      await prisma.invoice.findMany({ where, orderBy }),
      await prisma.payment.findMany({ where, orderBy }),
      await prisma.subscriptionSuspension.findMany({ where, orderBy }),
      await prisma.invoiceRegularization.findMany({ where, orderBy }),
      await prisma.auditLog.findMany({ where, orderBy }),
      await prisma.tenantSettings.findMany({ where }),
    ]);
  }

  async function subscribe(
    startDate: string,
    plan: Record<string, unknown> = TEN_DAYS,
  ): Promise<TestSubscription> {
    return workspace.subscribe(await workspace.plan(plan), { startDate });
  }

  async function previewRenewals(): Promise<RenewalPreview> {
    const res = await workspace.admin.get(`${RENEWALS}/preview`).expect(200);
    return res.body as RenewalPreview;
  }

  const changePaymentTerms = ({ tenantId }: TestSubscription) =>
    prisma.tenantSettings.update({
      where: { tenantId },
      data: { paymentTerms: 7 },
    });

  const cancelNow = (id: number) =>
    workspace.admin
      .patch(`/subscriptions/${id}/cancel`, { cancelAtPeriodEnd: false })
      .expect(200);

  const serviceChange = (id: number, change: string, effectiveAt: string) =>
    workspace.admin.get(
      `/subscriptions/${id}/${change}-preview?effectiveAt=${effectiveAt}`,
    );

  async function suspend(id: number, effectiveAt: string): Promise<void> {
    const res = await serviceChange(id, 'suspension', effectiveAt).expect(200);
    const { confirmation } = res.body as { confirmation: string };
    await workspace.admin
      .patch(`/subscriptions/${id}/suspend`, { effectiveAt, confirmation })
      .expect(200);
  }

  it('changes nothing, whatever is previewed', async () => {
    const { tenantId, customerId, productId, id } = await subscribe(
      daysAgo(35),
    );
    const suspended = await subscribe(daysAgo(15));
    await suspend(suspended.id, daysAgo(12));
    await prisma.subscription.update({
      where: { id },
      data: { status: 'PAST_DUE' },
    });
    const before = await snapshot(tenantId);

    for (const url of [
      `${RENEWALS}/preview`,
      '/admin/jobs/generate-due-invoices/preview',
      `/subscriptions/${id}/suspension-preview?effectiveAt=${daysAgo(1)}`,
      `/subscriptions/${suspended.id}/resumption-preview?effectiveAt=${daysAgo(1)}`,
      `/subscriptions/replacement-preview?customerId=${customerId}&productId=${productId}`,
    ]) {
      await workspace.admin.get(url).expect(200);
      expect({ url, data: await snapshot(tenantId) }).toEqual({
        url,
        data: before,
      });
    }
  });

  it('bills exactly the amounts and periods that were confirmed', async () => {
    const { id } = await subscribe(daysAgo(35));
    const [first] = await workspace.invoices(id);
    const { items } = await previewRenewals();
    expect(items).toHaveLength(1);
    expect(items[0].invoices).toHaveLength(3);

    expect(await workspace.catchUp()).toMatchObject({ updated: 1 });

    const issued = (await workspace.invoices(id)).filter(
      (invoice) => invoice.id !== first.id,
    );
    expect(
      issued.map(({ periodStart, periodEnd, amountDue }) => ({
        periodStart,
        periodEnd,
        amount: amountDue,
        currency: 'EUR',
      })),
    ).toEqual(items[0].invoices);
  });

  describe('confirmation of the renewals', () => {
    const changes: [
      string,
      (subscription: TestSubscription) => Promise<unknown>,
    ][] = [
      ['the subscription is canceled', ({ id }) => cancelNow(id)],
      ['the subscription is suspended', ({ id }) => suspend(id, daysAgo(1))],
      [
        'the subscription is set not to renew',
        ({ id }) =>
          workspace.admin
            .patch(`/subscriptions/${id}/cancel`, { cancelAtPeriodEnd: true })
            .expect(200),
      ],
      [
        'one of the periods is billed by hand',
        ({ id, customerId, currentPeriodEnd }) =>
          workspace.admin
            .post('/invoices', {
              subscriptionId: id,
              customerId,
              amountDue: 1000,
              periodStart: currentPeriodEnd,
              periodEnd: new Date(
                Date.parse(currentPeriodEnd) + 10 * DAY_MS,
              ).toISOString(),
              dueAt: new Date(Date.now() + DAY_MS).toISOString(),
            })
            .expect(201),
      ],
      ['another subscription is due', () => subscribe(daysAgo(15))],
      ['the payment terms change', (s) => changePaymentTerms(s)],
    ];

    it.each(changes)('is refused when %s', async (_, change) => {
      const subscription = await subscribe(daysAgo(35));
      const { confirmation } = await previewRenewals();

      await change(subscription);
      const before = await snapshot(subscription.tenantId);

      await workspace.admin
        .post(RENEWALS, { catchUpConfirmation: confirmation })
        .expect(409);
      expect(await snapshot(subscription.tenantId)).toBe(before);
    });

    it('is refused when it was already used', async () => {
      const { id } = await subscribe(daysAgo(35));
      const { confirmation } = await previewRenewals();
      const run = () =>
        workspace.admin.post(RENEWALS, { catchUpConfirmation: confirmation });

      await run().expect(201);
      await run().expect(409);
      expect(await workspace.invoices(id)).toHaveLength(4);
    });

    it.each<[string, (subscription: TestSubscription) => Promise<unknown>]>([
      ['is canceled', ({ id }) => cancelNow(id)],
      ['is suspended', ({ id }) => suspend(id, daysAgo(1))],
      ['gets other payment terms', (s) => changePaymentTerms(s)],
    ])(
      'does not bill a subscription that %s during the run',
      async (_, change) => {
        const first = await subscribe(daysAgo(38));
        const second = await subscribe(daysAgo(35));
        const { confirmation } = await previewRenewals();
        let expected: unknown;

        // Once the confirmation is accepted, just before the second one.
        const service = SubscriptionBillingService.prototype as unknown as {
          renewConfirmedItem: (...args: unknown[]) => Promise<boolean>;
        };
        const original = service.renewConfirmedItem;
        const spy = jest
          .spyOn(service, 'renewConfirmedItem')
          .mockImplementation(async function (this: unknown, ...args) {
            if (args[0] === second.id) {
              await change(second);
              expected = await workspace.invoices(second.id);
            }
            return original.apply(this, args) as Promise<boolean>;
          });

        try {
          const res = await workspace.admin
            .post(RENEWALS, { catchUpConfirmation: confirmation })
            .expect(201);
          expect(res.body).toMatchObject({ updated: 1, failed: 0 });
        } finally {
          spy.mockRestore();
        }

        expect(await workspace.invoices(first.id)).toHaveLength(4);
        expect(expected).toBeDefined();
        expect(await workspace.invoices(second.id)).toEqual(expected);
      },
    );
  });

  describe('confirmation of a suspension', () => {
    it.each<[string, (subscription: TestSubscription) => Promise<unknown>]>([
      [
        'an invoice is paid',
        async ({ id }) => {
          const [invoice] = await workspace.invoices(id);
          await workspace.pay(invoice).expect(201);
        },
      ],
      [
        'an invoice is voided',
        async ({ id }) => {
          const [invoice] = await workspace.invoices(id);
          await workspace.admin
            .patch(`/invoices/${invoice.id}/void`)
            .expect(200);
        },
      ],
      ['the missing periods are billed', () => workspace.catchUp()],
      ['the payment terms change', (s) => changePaymentTerms(s)],
    ])('is refused when %s', async (_, change) => {
      const subscription = await subscribe(daysAgo(25));
      const { id, tenantId } = subscription;
      const effectiveAt = daysAgo(1);
      const res = await serviceChange(id, 'suspension', effectiveAt).expect(
        200,
      );
      const { confirmation } = res.body as { confirmation: string };

      await change(subscription);
      const before = await snapshot(tenantId);

      await workspace.admin
        .patch(`/subscriptions/${id}/suspend`, { effectiveAt, confirmation })
        .expect(409);
      expect(await snapshot(tenantId)).toBe(before);
    });

    it('issues exactly the invoices it showed', async () => {
      const { id } = await subscribe(daysAgo(35));
      const effectiveAt = daysAgo(1);
      const known = (await workspace.invoices(id)).map((i) => i.id);
      const res = await serviceChange(id, 'suspension', effectiveAt).expect(
        200,
      );
      const preview = res.body as {
        periodsToBill: (Period & { amount: number })[];
        paymentTermsDays: number;
      };
      expect(preview).toMatchObject({ paymentTermsDays: 30 });
      expect(preview.periodsToBill.map(({ amount }) => amount)).toEqual([
        1000, 1000, 1000,
      ]);

      await suspend(id, effectiveAt);

      const issued = (await workspace.invoices(id)).filter(
        (i) => !known.includes(i.id),
      );
      expect(
        issued.map(({ periodStart, periodEnd, amountDue }) => ({
          periodStart,
          periodEnd,
          amount: amountDue,
        })),
      ).toEqual(preview.periodsToBill);
    });
  });

  it('refuses a resumption once the debt that was shown is paid', async () => {
    const { id } = await subscribe(daysAgo(8));
    await suspend(id, daysAgo(5));
    const effectiveAt = daysAgo(1);
    const res = await serviceChange(id, 'resumption', effectiveAt).expect(200);
    const { confirmation } = res.body as { confirmation: string };
    const [invoice] = await workspace.invoices(id);
    await workspace.pay(invoice).expect(201);

    await workspace.admin
      .patch(`/subscriptions/${id}/resume`, { effectiveAt, confirmation })
      .expect(409);
    expect((await workspace.subscription(id)).status).toBe('SUSPENDED');
  });
});
