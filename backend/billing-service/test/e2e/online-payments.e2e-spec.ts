import type { TestInvoice } from '../utils/e2e-billing';
import { TestWorkspace } from '../utils/e2e-billing';
import { StripeTestApp, StripeWorkspace } from '../utils/e2e-stripe';

jest.setTimeout(60_000);

/** With the simulator of test/utils, not with Stripe. */
describe('Online payments (e2e)', () => {
  let test: StripeTestApp;
  let company: StripeWorkspace;

  beforeAll(async () => {
    test = await StripeTestApp.start();
    company = await test.connected();
  });

  afterAll(() => test.stop());

  const view = async (token: string) => {
    const res = await test.open('', { token }).expect(200);
    return res.body as {
      canPay: boolean;
      isPaymentProcessing: boolean;
      remainingAmount: number;
      status: string;
    };
  };

  describe('the account of the company', () => {
    it('is created once, on her own terms with Stripe', async () => {
      const workspace = await TestWorkspace.create(test.server);
      const before = test.stripe.callsTo('POST', 'accounts').length;
      const first = await workspace.admin
        .post('/payment-account/onboarding')
        .expect(200);
      await workspace.admin.post('/payment-account/onboarding').expect(200);
      const created = test.stripe.callsTo('POST', 'accounts').slice(before);

      expect(created).toHaveLength(1);
      expect(created[0].body).toMatchObject({
        controller: {
          fees: { payer: 'account' },
          losses: { payments: 'stripe' },
          stripe_dashboard: { type: 'full' },
        },
      });
      expect((first.body as { url: string }).url).toContain('/onboarding/');
      const account = await workspace.admin.get('/payment-account').expect(200);
      expect(account.body).toMatchObject({
        isAvailable: true,
        isTestMode: true,
        isConnected: true,
        chargesEnabled: false,
      });
    });

    it('takes no payment before Stripe accepts it', async () => {
      const workspace = await TestWorkspace.create(test.server);
      await workspace.admin.post('/payment-account/onboarding').expect(200);
      const { id } = await workspace.subscribe(await workspace.plan());
      const [invoice] = await workspace.invoices(id);
      const link = await workspace.admin
        .post(`/invoices/${invoice.id}/payment-link`)
        .expect(200);
      const token = (link.body as { url: string }).url.split('#')[1];

      expect((await view(token)).canPay).toBe(false);
      await test.open('/checkout', { token, savesMethod: false }).expect(409);
    });

    it('stops at once when it is disconnected, then can come back', async () => {
      const other = await test.connected();
      const invoice = await other.invoice();
      const { sessionId, token } = await other.checkout(invoice.id);
      await other.admin.delete('/payment-account').expect(200);

      expect(test.stripe.get(sessionId).status).toBe('expired');
      expect((await view(token)).canPay).toBe(false);
      await other.admin.post('/payment-account/onboarding').expect(200);
      expect((await view(token)).canPay).toBe(true);
    });

    it('can be replaced after the company removed RevenueOps in Stripe', async () => {
      const other = await test.connected();
      const invoice = await other.invoice();
      await other.payOnline(invoice.id, { savesMethod: true });
      const event = await test.stripe.emit(
        'account.application.deauthorized',
        other.stripeAccountId,
      );
      await test.deliver(event).expect(200);
      const autoPay = await other.admin
        .get(`/customers/${invoice.customerId}/auto-pay`)
        .expect(200);
      await other.admin.post('/payment-account/onboarding').expect(200);
      const account = await other.admin.get('/payment-account').expect(200);

      expect(autoPay.body).toMatchObject({ isAutoPayEnabled: false });
      expect(
        (account.body as { stripeAccountId: string }).stripeAccountId,
      ).not.toBe(other.stripeAccountId);
      test.stripe.events.length = 0;
    });

    it('is only managed by an admin', async () => {
      const { email } = await company.workspace.addMember('USER');
      const member = await company.workspace.loginAs(email);
      const { id } = await company.invoice();

      await member.get('/payment-account').expect(200);
      await member.post('/payment-account/onboarding').expect(403);
      await member.post('/payment-account/refresh').expect(403);
      await member.delete('/payment-account').expect(403);
      await member.post(`/invoices/${id}/payment-link`).expect(403);
      await member.post(`/invoices/${id}/payment-link/renew`).expect(403);
      await member.post(`/invoices/${id}/online-refunds`, {}).expect(403);
    });
  });

  describe('the link of an invoice', () => {
    it('shows this invoice only, without the details of the company', async () => {
      const invoice = await company.invoice();
      const token = await company.token(invoice.id);
      const res = await test.open('', { token }).expect(200);

      expect(res.body).toMatchObject({
        invoiceNumber: invoice.invoiceNumber,
        remainingAmount: invoice.amountDue,
        canPay: true,
        isTestMode: true,
        autoPay: { isEnabled: false, method: null },
      });
      expect(Object.keys(res.body as object)).not.toEqual(
        expect.arrayContaining(['id', 'tenantId', 'customerId']),
      );
      const pdf = await test.open('/pdf', { token }).expect(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
    });

    it('stays the same until an admin renews it', async () => {
      const { id } = await company.invoice();
      const token = await company.token(id);
      expect(await company.token(id)).toBe(token);
      const res = await company.admin
        .post(`/invoices/${id}/payment-link/renew`)
        .expect(200);

      await test.open('', { token }).expect(404);
      await view((res.body as { url: string }).url.split('#')[1]);
    });

    it('cannot be made for the invoice of another company', async () => {
      const { id } = await company.invoice();
      const other = await TestWorkspace.create(test.server);

      await other.admin.post(`/invoices/${id}/payment-link`).expect(404);
      await other.admin.post(`/invoices/${id}/payment-link/renew`).expect(404);
    });

    it('refuses anything that is not a token', async () => {
      await test.open('', { token: 'x'.repeat(43) }).expect(404);
      await test.open('', { token: '' }).expect(400);
      await test.open('', { token: { not: null } }).expect(400);
    });
  });

  describe('a payment by the customer', () => {
    it('is collected on the account of the company, for what remains due', async () => {
      const invoice = await company.invoice();
      const partial = 400;
      await company.admin
        .post('/payments', {
          invoiceId: invoice.id,
          status: 'SUCCESS',
          amount: partial,
          currency: 'EUR',
          paidAt: new Date().toISOString(),
          remainingAfter: invoice.amountDue - partial,
        })
        .expect(201);
      const { sessionId, token } = await company.checkout(invoice.id);
      const [call] = test.stripe.callsTo('POST', 'checkout/sessions').slice(-1);

      expect(call.account).toBe(company.stripeAccountId);
      expect(call.body).toMatchObject({
        line_items: [{ price_data: { unit_amount: '600', currency: 'eur' } }],
      });
      // Nothing is paid because the customer says so.
      expect((await company.find(invoice.id)).status).toBe('ISSUED');

      await test.stripe.pay(sessionId);
      await test.deliverAll();
      const paid = await company.find(invoice.id);
      expect(paid).toMatchObject({
        status: 'PAID',
        amountPaid: invoice.amountDue,
        onlinePayments: [],
      });
      expect(paid.payments[1]).toMatchObject({
        amount: 600,
        status: 'SUCCESS',
        onlinePayment: { feeAmount: 34, status: 'SUCCEEDED' },
      });
      expect(await view(token)).toMatchObject({
        status: 'PAID',
        canPay: false,
      });
      await test.open('/checkout', { token, savesMethod: false }).expect(409);
    });

    it('is seen when the customer comes back, even before the event', async () => {
      const invoice = await company.invoice();
      const { sessionId, token } = await company.checkout(invoice.id);
      await test.stripe.pay(sessionId);

      expect((await view(token)).status).toBe('PAID');
      await test.deliverAll();
      expect((await company.find(invoice.id)).amountPaid).toBe(
        invoice.amountDue,
      );
    });

    it('is recorded once, with events twice, together and in disorder', async () => {
      const invoice = await company.invoice();
      const { sessionId } = await company.checkout(invoice.id);
      await test.stripe.refuse(sessionId);
      await test.stripe.pay(sessionId);
      const events = test.stripe.events.splice(0).reverse();
      const results = await Promise.all(
        [...events, ...events].map((event) =>
          test.deliver(event).then(({ status }) => status),
        ),
      );
      const paid = await company.find(invoice.id);

      expect(new Set(results)).toEqual(new Set([200]));
      expect(paid.amountPaid).toBe(invoice.amountDue);
      expect(paid.payments).toHaveLength(1);
    });

    it('lets the customer try another card', async () => {
      const invoice = await company.invoice();
      const { sessionId } = await company.checkout(invoice.id);
      await test.stripe.refuse(sessionId);
      await test.deliverAll();
      const refused = await company.find(invoice.id);
      expect(refused.payments).toEqual([]);
      expect(refused.onlinePayments).toHaveLength(1);

      await test.stripe.pay(sessionId);
      await test.deliverAll();
      expect((await company.find(invoice.id)).status).toBe('PAID');
    });

    it('waits for the money of a direct debit, which can bounce', async () => {
      const [good, bad] = [await company.invoice(), await company.invoice()];
      const goodIntent = await company.payOnline(good.id, {
        method: 'sepa_debit',
      });
      const badIntent = await company.payOnline(bad.id, {
        method: 'sepa_debit',
      });
      const token = await company.token(good.id);
      const late = { dueAt: new Date(Date.now() - 1000) };
      await test.prisma.invoice.updateMany({
        where: { id: { in: [good.id, bad.id] } },
        data: late,
      });
      await company.workspace.runJob('mark-overdue-invoices');

      expect(await view(token)).toMatchObject({
        status: 'ISSUED',
        canPay: false,
        isPaymentProcessing: true,
      });
      await test.open('/checkout', { token, savesMethod: false }).expect(409);

      await test.stripe.succeed(goodIntent);
      await test.stripe.bounce(badIntent);
      await test.deliverAll();
      expect((await company.find(good.id)).status).toBe('PAID');
      const bounced = await company.find(bad.id);
      expect(bounced.amountPaid).toBe(0);
      expect(bounced.payments).toMatchObject([{ status: 'FAILED' }]);
      expect((await view(await company.token(bad.id))).canPay).toBe(true);
    });
  });

  describe('nobody pays twice', () => {
    it('with two tabs: the first page is closed', async () => {
      const invoice = await company.invoice();
      const first = await company.checkout(invoice.id);
      const second = await company.checkout(invoice.id);

      expect(test.stripe.get(first.sessionId).status).toBe('expired');
      expect(test.stripe.get(second.sessionId).status).toBe('open');
    });

    it('with ten requests at the same time: one page is open', async () => {
      const invoice = await company.invoice();
      const token = await company.token(invoice.id);
      const before = test.stripe.callsTo('POST', 'checkout/sessions').length;
      const answers = await Promise.all(
        Array.from({ length: 10 }, () =>
          test
            .open('/checkout', { token, savesMethod: false })
            .then(({ status }) => status),
        ),
      );
      const open = (await company.attempts(invoice.id)).filter(
        ({ status }) => status === 'OPEN',
      );

      expect(answers).toContain(200);
      expect(answers.every((status) => [200, 409].includes(status))).toBe(true);
      expect(open).toHaveLength(1);
      const sessions = test.stripe
        .callsTo('POST', 'checkout/sessions')
        .slice(before);
      expect(sessions.length).toBe(
        answers.filter((status) => status === 200).length,
      );
    });

    it('after a payment recorded by hand, a void or a credit note', async () => {
      const invoices = [
        await company.invoice(),
        await company.invoice(),
        await company.invoice(),
      ];
      const pages: string[] = [];
      for (const { id } of invoices) {
        pages.push((await company.checkout(id)).sessionId);
      }
      await company.workspace.pay(invoices[0]).expect(201);
      await company.admin.patch(`/invoices/${invoices[1].id}/void`).expect(200);
      await company.admin
        .post(`/invoices/${invoices[2].id}/credit-notes`, {
          reason: 'Error',
        })
        .expect(201);

      expect(pages.map((id) => test.stripe.get(id).status as string)).toEqual([
        'expired',
        'expired',
        'expired',
      ]);
    });

    it('and what still arrives twice is kept, and shown to be given back', async () => {
      const invoice = await company.invoice();
      const { sessionId } = await company.checkout(invoice.id);
      await test.stripe.pay(sessionId);
      // Recorded by hand before the event.
      await company.workspace.pay(invoice).expect(201);
      await test.deliverAll();

      expect((await company.find(invoice.id)).amountPaid).toBe(
        2 * invoice.amountDue,
      );
      const actions = await company.admin
        .get('/revenue-actions?type=REFUND_DUE&pageSize=100')
        .expect(200);
      expect(
        (actions.body as { data: { entityId: number }[] }).data.map(
          ({ entityId }) => entityId,
        ),
      ).toContain(invoice.id);
    });

    it('and a payment made online is not canceled by hand', async () => {
      const invoice = await company.invoice();
      await company.payOnline(invoice.id);
      const { payments } = await company.find(invoice.id);

      await company.admin
        .patch(`/payments/${payments[0].id}/cancel`, { reason: 'Mistake' })
        .expect(409);
    });
  });

  describe('when Stripe fails', () => {
    let invoice: TestInvoice;

    beforeAll(async () => {
      invoice = await company.invoice();
    });
    afterEach(() => test.stripe.failures.clear());

    it('a refused page leaves the invoice payable', async () => {
      const token = await company.token(invoice.id);
      test.stripe.failures.set('POST checkout/sessions', 'refuse');
      await test.open('/checkout', { token, savesMethod: false }).expect(409);
      test.stripe.failures.clear();

      await test.open('/checkout', { token, savesMethod: false }).expect(200);
    });

    it('an answer that never comes says to try again', async () => {
      const token = await company.token(invoice.id);
      test.stripe.failures.set('POST checkout/sessions', 'lose_answer');
      const res = await test
        .open('/checkout', { token, savesMethod: false })
        .expect(502);

      expect((res.body as { message: string }).message).toBe(
        'Stripe does not answer. Try again later.',
      );
    });

    it('an event is refused, then done when it is sent again', async () => {
      const { sessionId } = await company.checkout(invoice.id);
      const { id } = await test.stripe.pay(sessionId);
      const [event] = test.stripe.events.splice(0).slice(-1);
      test.stripe.failures.set(`GET payment_intents/${id}`, 'refuse');
      await test.deliver(event).expect(500);
      expect((await company.find(invoice.id)).status).toBe('ISSUED');

      test.stripe.failures.clear();
      await test.deliver(event).expect(200);
      expect((await company.find(invoice.id)).status).toBe('PAID');
      const journal = await test.prisma.stripeEvent.findUniqueOrThrow({
        where: { id: event.id as string },
      });
      expect(journal.attempts).toBe(2);
      expect(journal.processedAt).not.toBeNull();
    });
  });

  describe('the events', () => {
    it('are refused without the signature of Stripe', async () => {
      const event = { id: 'evt_forged', object: 'event', type: 'x' };
      await test.deliver(event, 'whsec_other').expect(400);
      const journal = await test.prisma.stripeEvent.findMany({
        where: { id: 'evt_forged' },
      });

      expect(journal).toEqual([]);
    });

    it('never reach the invoice of another company', async () => {
      const invoice = await company.invoice();
      const { sessionId } = await company.checkout(invoice.id);
      const other = await test.connected();
      await test.stripe.pay(sessionId);

      for (const event of test.stripe.events.splice(0)) {
        await test
          .deliver({ ...event, account: other.stripeAccountId })
          .expect(200);
      }

      expect((await company.find(invoice.id)).status).toBe('ISSUED');
    });

    it('of the real mode change nothing in the test mode', async () => {
      const invoice = await company.invoice();
      const { sessionId } = await company.checkout(invoice.id);
      await test.stripe.pay(sessionId);

      for (const event of test.stripe.events.splice(0)) {
        await test.deliver({ ...event, livemode: true }).expect(200);
      }

      expect((await company.find(invoice.id)).status).toBe('ISSUED');
    });
  });
});
