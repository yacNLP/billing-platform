import { PrismaService } from '../../src/prisma.service';
import { createE2eApp, TestApp } from '../utils/e2e-app';
import {
  DAY_MS,
  type TestInvoice,
  type TestSubscription,
  TestWorkspace,
} from '../utils/e2e-billing';

type Price = { quantity: number; unitAmount: number; discountAmount: number };
type Preview = {
  before: Price & { amount: number };
  after: Price & { amount: number };
  proration: {
    remainingDays: number;
    totalDays: number;
    amount: number;
  } | null;
  invoice: { amount: number; amountTax: number | null } | null;
  creditNotes: { invoiceId: number; amount: number; toRefund: number }[];
  notCredited: number;
  nothingBilled: string | null;
  nextPeriod: { startsAt: string; amount: number } | null;
  confirmation: string;
};
type View = TestSubscription & {
  planId: number;
  quantity: number;
  intervalSnapshot: string;
  price: Price & { amount: number };
  nextPrice: (Price & { amount: number }) | null;
  changes: { id: number; planId: number; quantity: number }[];
  discounts: { rate: number | null; endsAt: string | null }[];
};
type Change = Record<string, unknown> & { when: 'NOW' | 'NEXT_PERIOD' };

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();
const NOW = { when: 'NOW' } as const;
const NEXT = { when: 'NEXT_PERIOD' } as const;

describe('Subscription changes e2e', () => {
  let test: TestApp;
  let prisma: PrismaService;
  let workspace: TestWorkspace;
  let productId: number;
  let starter: number;
  let pro: number;

  /** Ten days at 10 €, unless told otherwise. */
  const plan = (amount: number, overrides = {}) =>
    workspace.plan({
      productId,
      amount,
      interval: 'DAY',
      intervalCount: 10,
      name: `Plan ${amount}`,
      ...overrides,
    });
  const preview = async (id: number, change: Change) => {
    const query = new URLSearchParams(change as Record<string, string>);
    const res = await workspace.admin
      .get(`/subscriptions/${id}/changes/preview?${query.toString()}`)
      .expect(200);
    return res.body as Preview;
  };
  const send = (id: number, change: Change, confirmation: string) =>
    workspace.admin.post(`/subscriptions/${id}/changes`, {
      ...change,
      confirmation,
    });
  const change = async (id: number, wanted: Change) => {
    const { confirmation } = await preview(id, wanted);
    const res = await send(id, wanted, confirmation).expect(200);
    return res.body as View;
  };
  const read = async (path: string): Promise<unknown> =>
    (await workspace.admin.get(path).expect(200)).body;
  const view = async (id: number) =>
    (await workspace.subscription(id)) as unknown as View;
  /** Makes the current period end a moment ago, as if the time had passed. */
  const finishPeriod = async (id: number) => {
    const { currentPeriodEnd } = await workspace.subscription(id);
    const shift = Date.parse(currentPeriodEnd) - Date.now() + 1000;
    const back = (date: Date) => new Date(date.getTime() - shift);
    const { startDate, currentPeriodStart, trialEnd } =
      await prisma.subscription.findUniqueOrThrow({ where: { id } });
    await prisma.subscription.update({
      where: { id },
      data: {
        startDate: back(startDate),
        currentPeriodStart: back(currentPeriodStart),
        currentPeriodEnd: back(new Date(currentPeriodEnd)),
        trialEnd: trialEnd && back(trialEnd),
      },
    });

    for (const { id: invoiceId, ...invoice } of await prisma.invoice.findMany({
      where: { subscriptionId: id },
    })) {
      await prisma.invoice.update({
        where: { id: invoiceId },
        data: {
          periodStart: back(invoice.periodStart),
          periodEnd: back(invoice.periodEnd),
        },
      });
    }

    for (const row of await prisma.subscriptionDiscount.findMany({
      where: { subscriptionId: id },
    })) {
      await prisma.subscriptionDiscount.update({
        where: { id: row.id },
        data: {
          startsAt: back(row.startsAt),
          endsAt: row.endsAt && back(row.endsAt),
        },
      });
    }
  };
  const renew = async (id: number) => {
    await finishPeriod(id);
    await workspace.runJob('renew-due-subscriptions');
    const invoices = await workspace.invoices(id);
    return invoices[invoices.length - 1];
  };

  beforeAll(async () => {
    test = await createE2eApp();
    prisma = test.app.get(PrismaService);
  });
  beforeEach(async () => {
    workspace = await TestWorkspace.create(test.server);
    productId = await workspace.product();
    starter = await plan(1000);
    pro = await plan(3000);
  });
  afterAll(() => test.app.close());

  describe('at once', () => {
    it('bills the days that are left of a more expensive plan', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      const consequences = await preview(id, { ...NOW, planId: pro });

      expect(consequences).toMatchObject({
        before: { amount: 1000 },
        after: { amount: 3000 },
        proration: { remainingDays: 7, totalDays: 10, amount: 1400 },
        invoice: { amount: 1400 },
        creditNotes: [],
        nextPeriod: { amount: 3000 },
      });
      // A preview writes nothing.
      expect(await workspace.invoices(id)).toHaveLength(1);

      const changed = await change(id, { ...NOW, planId: pro });
      expect(changed).toMatchObject({ planId: pro, amountSnapshot: 3000 });
      const [first, added] = await workspace.invoices(id);
      expect(first.amountDue).toBe(1000);
      expect(added).toMatchObject({ amountDue: 1400, status: 'ISSUED' });
      expect(added.periodEnd).toBe(first.periodEnd);

      const body = await read(`/invoices/${added.id}`);
      const [line] = (body as { lines: { description: string }[] }).lines;
      expect(line.description).toMatch(/^Passage de Plan 1000 à Plan 3000, du/);

      // The jobs bill nothing more for this period, then the new price.
      await workspace.runJob('generate-due-invoices');
      expect(await workspace.invoices(id)).toHaveLength(2);
      expect((await renew(id)).amountDue).toBe(3000);
    });

    it('bills whole periods when it changes on the first day, even twice', async () => {
      const { id } = await workspace.subscribe(starter);

      for (const quantity of [2, 3]) {
        const { proration } = await preview(id, { ...NOW, quantity });
        expect(proration).toMatchObject({ remainingDays: 10, amount: 1000 });
        await change(id, { ...NOW, quantity });
      }

      const invoices = await workspace.invoices(id);
      expect(invoices.map(({ amountDue }) => amountDue)).toEqual([
        1000, 1000, 1000,
      ]);
    });

    it('adds the VAT to the difference', async () => {
      await workspace.admin
        .put('/tenant-settings', {
          companyName: 'Seller',
          billingEmail: 'billing@example.com',
          country: 'FR',
          defaultCurrency: 'EUR',
          paymentTerms: 30,
          vatRegime: 'STANDARD',
          siren: '303265045',
          vatNumber: 'FR40303265045',
          addressLine1: '1 rue',
          postalCode: '75001',
          city: 'Paris',
        })
        .expect(200);
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });

      expect(await preview(id, { ...NOW, quantity: 2 })).toMatchObject({
        invoice: { amountExclTax: 700, amountTax: 140, amount: 840 },
        nextPeriod: { amount: 2400 },
      });
      await change(id, { ...NOW, quantity: 2 });
      expect((await workspace.invoices(id))[1].amountDue).toBe(840);

      expect(await preview(id, { ...NOW, quantity: 1 })).toMatchObject({
        creditNotes: [{ amount: 840, toRefund: 0 }],
      });
    });

    it('credits the days that are left of a cheaper plan', async () => {
      const { id } = await workspace.subscribe(pro, { startDate: daysAgo(3) });
      const [invoice] = await workspace.invoices(id);

      await change(id, { ...NOW, planId: starter });

      const body = await read(`/invoices/${invoice.id}`);
      expect(body).toMatchObject({
        amountDue: 3000,
        amountCredited: 1400,
        status: 'ISSUED',
      });
      expect(await workspace.invoices(id)).toHaveLength(1);
      expect((await renew(id)).amountDue).toBe(1000);
    });

    it('says what is to be given back when the invoice is paid', async () => {
      const { id } = await workspace.subscribe(pro, { startDate: daysAgo(3) });
      const [invoice] = await workspace.invoices(id);
      await workspace.pay(invoice).expect(201);

      expect(await preview(id, { ...NOW, planId: starter })).toMatchObject({
        creditNotes: [{ invoiceId: invoice.id, amount: 1400, toRefund: 1400 }],
      });
      await change(id, { ...NOW, planId: starter });
      const body = await read('/revenue-actions');
      expect(JSON.stringify(body)).toContain(invoice.invoiceNumber);
    });

    it('goes back the same day without a cent of difference', async () => {
      const odd = await plan(1337);
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      await change(id, { ...NOW, planId: odd });
      await change(id, { ...NOW, planId: starter });

      const [first, added] = await workspace.invoices(id);
      expect(first).toMatchObject({ amountCredited: 0, status: 'ISSUED' });
      expect(added).toMatchObject({ amountDue: 236, status: 'VOID' });
    });

    it('takes a reduction from the latest invoice, then from the first', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
        quantity: 2,
      });
      await change(id, { ...NOW, quantity: 3 });
      await change(id, { ...NOW, quantity: 1 });

      const [first, added] = await workspace.invoices(id);
      expect(first).toMatchObject({ amountDue: 2000, amountCredited: 700 });
      expect(added).toMatchObject({ amountDue: 700, amountCredited: 700 });
    });

    it('credits no more than what the invoice still has', async () => {
      const { id } = await workspace.subscribe(pro, { startDate: daysAgo(0) });
      const [invoice] = await workspace.invoices(id);
      await workspace.admin
        .post(`/invoices/${invoice.id}/credit-notes`, {
          reason: 'Gesture',
          lines: [{ invoiceLineId: await lineOf(invoice), amount: 2500 }],
          remainingAfter: 500,
        })
        .expect(201);

      expect(await preview(id, { ...NOW, planId: starter })).toMatchObject({
        creditNotes: [{ amount: 500 }],
        notCredited: 1500,
      });
    });

    it('bills nothing for a period whose invoice was voided', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      const [invoice] = await workspace.invoices(id);
      await workspace.admin.patch(`/invoices/${invoice.id}/void`).expect(200);

      expect(await preview(id, { ...NOW, planId: pro })).toMatchObject({
        nothingBilled: 'NO_INVOICE',
        invoice: null,
      });
      await change(id, { ...NOW, planId: pro });
      expect(await workspace.invoices(id)).toHaveLength(1);
    });

    it('changes a trial without billing anything', async () => {
      const { id } = await workspace.subscribe(
        await plan(1000, { trialDays: 5 }),
        { startDate: daysAgo(1) },
      );
      const monthly = await plan(5000, { interval: 'MONTH', intervalCount: 1 });
      const before = await view(id);

      expect(await preview(id, { ...NOW, planId: monthly })).toMatchObject({
        nothingBilled: 'TRIAL',
        nextPeriod: { amount: 5000 },
      });
      const changed = await change(id, { ...NOW, planId: monthly });
      expect(changed).toMatchObject({
        intervalSnapshot: 'MONTH',
        trialEnd: before.trialEnd,
        currentPeriodEnd: before.currentPeriodEnd,
      });
      expect(await workspace.invoices(id)).toHaveLength(0);
      expect((await renew(id)).amountDue).toBe(5000);
    });

    it('plans again the first period of one that did not start', async () => {
      const startDate = new Date(Date.now() + 5 * DAY_MS).toISOString();
      const { id } = await workspace.subscribe(starter, { startDate });
      const longer = await plan(1000, { intervalCount: 20 });

      const changed = await change(id, { ...NOW, planId: longer });
      // A period starts with its day.
      const firstDay = Date.parse(startDate.slice(0, 10));
      expect(Date.parse(changed.currentPeriodEnd) - firstDay).toBe(20 * DAY_MS);
    });

    it('keeps the agreed price unless the plan is chosen again', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      await workspace.admin
        .patch(`/plans/${starter}`, { amount: 2000 })
        .expect(200);

      expect(await preview(id, { ...NOW, quantity: 2 })).toMatchObject({
        after: { unitAmount: 1000, amount: 2000 },
      });
      expect(await preview(id, { ...NOW, planId: starter })).toMatchObject({
        after: { unitAmount: 2000 },
      });
    });
  });

  describe('at the next period', () => {
    it('waits for the renewal, with the price agreed today', async () => {
      const { id } = await workspace.subscribe(pro, { startDate: daysAgo(3) });
      const scheduled = await change(id, {
        ...NEXT,
        planId: starter,
        quantity: 2,
      });

      expect(scheduled).toMatchObject({
        planId: pro,
        price: { amount: 3000 },
        nextPrice: { amount: 2000 },
        changes: [{ planId: starter, quantity: 2 }],
      });
      expect(await workspace.invoices(id)).toHaveLength(1);
      await workspace.admin
        .patch(`/plans/${starter}`, { amount: 9999 })
        .expect(200);

      expect((await renew(id)).amountDue).toBe(2000);
      expect(await view(id)).toMatchObject({
        planId: starter,
        quantity: 2,
        changes: [],
      });
    });

    it('starts the new interval at the renewal', async () => {
      const yearly = await plan(9000, { interval: 'YEAR', intervalCount: 1 });
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      await workspace.admin
        .get(`/subscriptions/${id}/changes/preview?when=NOW&planId=${yearly}`)
        .expect(400);

      await change(id, { ...NEXT, planId: yearly });
      const invoice = await renew(id);
      const days =
        (Date.parse(invoice.periodEnd) - Date.parse(invoice.periodStart)) /
        DAY_MS;
      expect(invoice.amountDue).toBe(9000);
      expect([365, 366]).toContain(days);
    });

    it('shows the new price in the preview of the renewals', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      await change(id, { ...NEXT, planId: pro });
      await finishPeriod(id);
      const body = await read('/admin/jobs/renew-due-subscriptions/preview');

      expect(body).toMatchObject({
        items: [{ subscriptionId: id, invoices: [{ amount: 3000 }] }],
      });
      // Too late: the period that would change is already due.
      await workspace.admin
        .get(`/subscriptions/${id}/changes/preview?when=NOW&planId=${pro}`)
        .expect(409);
    });

    it('is replaced by a later change, or forgotten', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      await change(id, { ...NEXT, planId: pro });
      const replaced = await change(id, { ...NEXT, quantity: 4 });
      expect(replaced.changes).toMatchObject([
        { planId: starter, quantity: 4 },
      ]);

      await workspace.admin
        .delete(`/subscriptions/${id}/changes/waiting`)
        .expect(200);
      await workspace.admin
        .delete(`/subscriptions/${id}/changes/waiting`)
        .expect(404);
      expect((await renew(id)).amountDue).toBe(1000);
    });

    it('is refused when there is no next period, and forgotten at the end', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      await change(id, { ...NEXT, planId: pro });
      await workspace.admin
        .patch(`/subscriptions/${id}/cancel`, { cancelAtPeriodEnd: true })
        .expect(200);
      await workspace.admin
        .get(`/subscriptions/${id}/changes/preview?when=NEXT_PERIOD&quantity=9`)
        .expect(409);
      await workspace.admin
        .patch(`/subscriptions/${id}/cancel`, { cancelAtPeriodEnd: false })
        .expect(200);

      expect((await view(id)).changes).toEqual([]);
    });

    it('applies to the new cycle of a resumption', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      await change(id, { ...NEXT, planId: pro });
      await finishPeriod(id);
      const suspendedAt = new Date(Date.now() - 500).toISOString();
      await workspace.runJob('renew-due-subscriptions');
      // The renewal took the change; the period after it is what is suspended.
      expect((await view(id)).planId).toBe(pro);
      await change(id, { ...NEXT, planId: starter });
      await prisma.invoice.updateMany({
        where: { subscriptionId: id },
        data: { status: 'VOID' },
      });
      const service = async (step: string, path: string, at: string) => {
        const body = await read(
          `/subscriptions/${id}/${step}-preview?effectiveAt=${at}`,
        );
        await workspace.admin
          .patch(`/subscriptions/${id}/${path}`, {
            effectiveAt: at,
            confirmation: (body as Preview).confirmation,
          })
          .expect(200);
        return body as { periodToBill: { amount: number } | null };
      };
      await service('suspension', 'suspend', suspendedAt);
      const resumedAt = new Date().toISOString();
      const resumed = await service('resumption', 'resume', resumedAt);

      expect(resumed.periodToBill?.amount).toBe(1000);
      expect(await view(id)).toMatchObject({ planId: starter, changes: [] });
      const invoices = await workspace.invoices(id);
      const [latest] = invoices.sort((a, b) => b.id - a.id);
      expect(latest.amountDue).toBe(1000);
    });
  });

  describe('guards', () => {
    it('needs the confirmation of what was shown', async () => {
      const { id } = await workspace.subscribe(pro, { startDate: daysAgo(3) });
      const wanted = { ...NOW, planId: starter };
      const { confirmation } = await preview(id, wanted);
      const [invoice] = await workspace.invoices(id);
      await workspace.pay(invoice).expect(201);

      await send(id, wanted, confirmation).expect(409);
      expect((await view(id)).planId).toBe(pro);
    });

    it('applies once a change sent several times together', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      const wanted = { ...NOW, planId: pro };
      const { confirmation } = await preview(id, wanted);
      const answers = await Promise.all(
        [1, 2, 3, 4].map(() => send(id, wanted, confirmation)),
      );

      expect(answers.map(({ status }) => status).sort()).toEqual([
        200, 409, 409, 409,
      ]);
      expect(await workspace.invoices(id)).toHaveLength(2);
    });

    it('refuses another product, another currency and an inactive plan', async () => {
      const { id } = await workspace.subscribe(starter);
      const otherCurrency = await plan(1000);
      // One currency for a company today: older data can have another.
      await prisma.plan.update({
        where: { id: otherCurrency },
        data: { currency: 'USD' },
      });
      const others = [
        await workspace.plan(),
        otherCurrency,
        await plan(1000, { active: false }),
        999_999_999,
      ];

      for (const planId of others) {
        await workspace.admin
          .get(`/subscriptions/${id}/changes/preview?when=NOW&planId=${planId}`)
          .expect(400);
      }

      for (const query of ['quantity=0', 'quantity=1.5', 'quantity=1&when=X']) {
        await workspace.admin
          .get(`/subscriptions/${id}/changes/preview?when=NOW&${query}`)
          .expect(400);
      }

      // Nothing would change.
      await workspace.admin
        .get(`/subscriptions/${id}/changes/preview?when=NOW&quantity=1`)
        .expect(409);
    });

    it('refuses the plan of another company, and a member', async () => {
      const { id } = await workspace.subscribe(starter);
      const other = await TestWorkspace.create(test.server);
      const theirs = await other.plan();
      await workspace.admin
        .get(`/subscriptions/${id}/changes/preview?when=NOW&planId=${theirs}`)
        .expect(400);
      await other.admin.get(`/subscriptions/${id}/changes`).expect(404);

      const member = await workspace.loginAs(
        (await workspace.addMember('USER')).email,
      );
      await member.get(`/subscriptions/${id}/changes`).expect(200);
      await member
        .post(`/subscriptions/${id}/changes`, {
          ...NOW,
          quantity: 2,
          confirmation: 'x',
        })
        .expect(403);
      await member
        .put(`/subscriptions/${id}/discount`, { rate: 1000 })
        .expect(403);
    });

    it('keeps each change with its documents', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      await change(id, { ...NOW, planId: pro });
      await change(id, { ...NOW, planId: starter });
      const body = await read(`/subscriptions/${id}/changes`);

      expect(body).toMatchObject([
        {
          fromAmount: 3000,
          amount: 1000,
          invoices: [],
          creditNotes: [{ amount: 1400 }],
        },
        { fromAmount: 1000, amount: 3000, invoices: [{ amountDue: 1400 }] },
      ]);
    });
  });

  describe('discounts', () => {
    const setDiscount = (id: number, body: object) =>
      workspace.admin.put(`/subscriptions/${id}/discount`, body);

    it('counts from the first period of a new subscription', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
        quantity: 3,
        discount: { rate: 1000, periods: 1 },
      });
      const [first] = await workspace.invoices(id);

      expect(first.amountDue).toBe(2700);
      expect(await view(id)).toMatchObject({
        price: { amount: 2700, discountAmount: 300 },
        nextPrice: { amount: 3000 },
      });
      const body = await read(`/invoices/${first.id}`);
      expect(body).toMatchObject({
        lines: [
          { quantity: 3, unitAmount: 1000, discountAmount: 300, amount: 2700 },
        ],
      });
      await workspace.admin.get(`/invoices/${first.id}/pdf`).expect(200);
      expect((await renew(id)).amountDue).toBe(3000);
    });

    it('changes the next invoices, never the current one', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
      });
      await setDiscount(id, { amount: 250, periods: 2 }).expect(200);

      expect(await view(id)).toMatchObject({
        price: { amount: 1000 },
        nextPrice: { amount: 750 },
      });
      expect((await renew(id)).amountDue).toBe(750);
      expect((await renew(id)).amountDue).toBe(750);
      expect((await renew(id)).amountDue).toBe(1000);
    });

    it('is replaced, then ended, from the next period', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
        discount: { rate: 1000 },
      });
      await setDiscount(id, { rate: 2000 }).expect(200);
      expect(await view(id)).toMatchObject({
        price: { amount: 900 },
        nextPrice: { amount: 800 },
      });
      await workspace.admin.delete(`/subscriptions/${id}/discount`).expect(200);
      expect(await view(id)).toMatchObject({
        price: { amount: 900 },
        nextPrice: { amount: 1000 },
      });
      await workspace.admin.delete(`/subscriptions/${id}/discount`).expect(409);
    });

    it('is part of the difference billed by a change', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
        discount: { rate: 1000 },
      });

      expect(await preview(id, { ...NOW, planId: pro })).toMatchObject({
        before: { amount: 900 },
        after: { amount: 2700 },
        proration: { amount: 1260 },
      });
    });

    it('stays under the price', async () => {
      const { id } = await workspace.subscribe(starter, {
        startDate: daysAgo(3),
        quantity: 2,
        discount: { amount: 1500 },
      });
      await setDiscount(id, { amount: 2000 }).expect(400);
      await setDiscount(id, {}).expect(400);
      await setDiscount(id, { rate: 1000, amount: 10 }).expect(400);
      await setDiscount(id, { rate: 10_000 }).expect(400);
      await workspace.admin
        .get(`/subscriptions/${id}/changes/preview?when=NEXT_PERIOD&quantity=1`)
        .expect(400);
    });

    it('counts in the MRR with the quantity', async () => {
      const monthly = await workspace.plan({ amount: 1000 });
      await workspace.subscribe(monthly, {
        quantity: 5,
        discount: { rate: 1000 },
      });
      const body = await read('/analytics/summary');

      expect(JSON.stringify(body)).toContain('"activeMrr":4500');
    });
  });

  async function lineOf({ id }: TestInvoice): Promise<number> {
    const body = await read(`/invoices/${id}`);
    return (body as { lines: { id: number }[] }).lines[0].id;
  }
});
