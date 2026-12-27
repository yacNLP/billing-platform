import type { AccountingPreview } from '../../src/accounting/accounting.service';
import { DEFAULT_ACCOUNTS } from '../../src/accounting/accounting-settings';
import { DAY_MS, TestWorkspace } from '../utils/e2e-billing';
import { StripeTestApp, StripeWorkspace } from '../utils/e2e-stripe';

jest.setTimeout(60_000);

/** With the simulator of test/utils, not with Stripe. */
describe('Online refunds and disputes (e2e)', () => {
  let test: StripeTestApp;
  let company: StripeWorkspace;

  beforeAll(async () => {
    test = await StripeTestApp.start();
    company = await test.connected();
  });

  afterEach(() => test.stripe.failures.clear());
  afterAll(() => test.stop());

  /** Paid online, then credited in full: the money has to be given back. */
  const toRefund = async () => {
    const invoice = await company.invoice();
    const intentId = await company.payOnline(invoice.id);
    await company.admin
      .post(`/invoices/${invoice.id}/credit-notes`, { reason: 'Canceled' })
      .expect(201);
    const { payments } = await company.find(invoice.id);

    return { invoice, intentId, paymentId: payments[0].id };
  };
  const refund = (invoiceId: number, body: object) =>
    company.admin.post(`/invoices/${invoiceId}/online-refunds`, {
      reason: 'Canceled order',
      ...body,
    });

  it('gives the money back with Stripe, once', async () => {
    const { intentId, invoice, paymentId } = await toRefund();
    const body = { amount: invoice.amountDue, paymentId };
    const answers = await Promise.all([
      refund(invoice.id, body),
      refund(invoice.id, body),
    ]);
    await test.stripe.emit('charge.refunded', intentId);
    test.stripe.events.length = 0;
    const calls = test.stripe
      .callsTo('POST', 'refunds')
      .filter((call) => call.body.payment_intent === intentId);

    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(calls).toHaveLength(1);
    expect(calls[0].account).toBe(company.stripeAccountId);
    const after = await company.find(invoice.id);
    expect(after.amountPaid).toBe(0);
    expect(after.refunds).toMatchObject([
      { amount: invoice.amountDue, onlineStatus: 'SUCCEEDED' },
    ]);
    await company.admin
      .patch(`/invoices/${invoice.id}/refunds/${after.refunds[0].id}/cancel`, {
        reason: 'Mistake',
      })
      .expect(409);
  });

  it('asks for a credit note first, and for an online payment', async () => {
    const paid = await company.invoice();
    await company.payOnline(paid.id);
    const { payments } = await company.find(paid.id);
    await refund(paid.id, { amount: 100, paymentId: payments[0].id }).expect(
      409,
    );

    const manual = await company.invoice();
    const res = await company.workspace.pay(manual).expect(201);
    await refund(manual.id, {
      amount: 100,
      paymentId: (res.body as { id: number }).id,
    }).expect(400);
  });

  it('is not possible from another company', async () => {
    const { invoice, paymentId } = await toRefund();
    const other = await TestWorkspace.create(test.server);

    await other.admin
      .post(`/invoices/${invoice.id}/online-refunds`, {
        amount: invoice.amountDue,
        paymentId,
        reason: 'Theft',
      })
      .expect(404);
    expect((await company.find(invoice.id)).refunds).toEqual([]);
  });

  it('forgets a refund that Stripe refuses', async () => {
    const { invoice, paymentId } = await toRefund();
    test.stripe.failures.set('POST refunds', 'refuse');
    await refund(invoice.id, { amount: invoice.amountDue, paymentId }).expect(
      409,
    );
    const after = await company.find(invoice.id);

    expect(after.amountPaid).toBe(invoice.amountDue);
    expect(after.refunds[0].canceledAt).not.toBeNull();
  });

  it('finishes an interrupted refund without giving the money twice', async () => {
    const { intentId, invoice, paymentId } = await toRefund();
    test.stripe.failures.set('POST refunds', 'lose_answer');
    await refund(invoice.id, { amount: invoice.amountDue, paymentId }).expect(
      502,
    );
    test.stripe.failures.clear();
    expect((await company.find(invoice.id)).refunds).toMatchObject([
      { onlineStatus: 'PENDING', canceledAt: null },
    ]);
    await company.workspace.runJob('collect-payments');

    const after = await company.find(invoice.id);
    expect(after.refunds).toMatchObject([
      { onlineStatus: 'SUCCEEDED', canceledAt: null },
    ]);
    expect(after.amountPaid).toBe(0);
    // Stripe refuses to give back more than the payment.
    await expect(test.stripe.refundInDashboard(intentId, 1)).rejects.toThrow();
  });

  it('records what the company refunds in Stripe, and a refund that fails', async () => {
    const invoice = await company.invoice();
    const intentId = await company.payOnline(invoice.id);
    const { id } = await test.stripe.refundInDashboard(intentId, 300);
    await test.deliverAll();
    const refunded = await company.find(invoice.id);
    expect(refunded).toMatchObject({
      status: 'ISSUED',
      amountPaid: invoice.amountDue - 300,
      refunds: [{ amount: 300, reason: 'Refunded in Stripe' }],
    });

    await test.stripe.updateRefund(id, 'failed');
    await test.deliverAll();
    const failed = await company.find(invoice.id);
    expect(failed).toMatchObject({
      status: 'PAID',
      amountPaid: invoice.amountDue,
    });
    expect(failed.refunds[0].canceledAt).not.toBeNull();
  });

  it('asks to answer a dispute, then takes its money back if it is lost', async () => {
    const invoice = await company.invoice();
    const intentId = await company.payOnline(invoice.id);
    const { id } = await test.stripe.dispute(intentId);
    await test.deliverAll();
    const actions = async () => {
      const res = await company.admin
        .get('/revenue-actions?type=PAYMENT_DISPUTE')
        .expect(200);
      return (res.body as { data: { entityId: number }[] }).data.map(
        ({ entityId }) => entityId,
      );
    };
    expect(await actions()).toContain(invoice.id);
    expect((await company.find(invoice.id)).status).toBe('PAID');

    await test.stripe.updateDispute(id, 'lost');
    const [lost] = test.stripe.events;
    await test.deliverAll();
    // The same news under another event.
    await test.deliver({ ...lost, id: 'evt_lost_again' }).expect(200);
    const due = await company.find(invoice.id);
    expect(await actions()).not.toContain(invoice.id);
    expect(due).toMatchObject({ status: 'ISSUED', amountPaid: 0 });
    expect(due.payments[0].disputes).toMatchObject([{ status: 'lost' }]);
    expect(due.refunds).toHaveLength(1);

    await test.stripe.updateDispute(id, 'won');
    await test.deliverAll();
    expect(await company.find(invoice.id)).toMatchObject({
      status: 'PAID',
      amountPaid: invoice.amountDue,
    });
  });

  it('understands a dispute that comes before the payment', async () => {
    const invoice = await company.invoice();
    const { sessionId } = await company.checkout(invoice.id);
    const { id } = await test.stripe.pay(sessionId);
    test.stripe.events.length = 0;
    await test.stripe.dispute(id);
    await test.deliverAll();
    const { payments, status } = await company.find(invoice.id);

    expect(status).toBe('PAID');
    expect(payments[0].disputes).toHaveLength(1);
  });

  describe('a refund that the bank has not confirmed', () => {
    beforeEach(async () => {
      company = await test.connected();
    });

    const DAYS_AGO = 40;
    const today = () => new Date().toISOString().slice(0, 10);
    /** What each screen and each file says was collected and given back. */
    const books = async (customerId: number) => {
      const read = async <T>(url: string) =>
        (await company.admin.get(url).expect(200)).body as T;
      const [summary, report, accounting, customer] = await Promise.all([
        read<{ revenueThisMonth: number; totalRevenuePaid: number }>(
          '/analytics/summary',
        ),
        read<{ months: { refunded: number }[] }>('/analytics/revenue'),
        read<AccountingPreview>(
          `/accounting/preview?from=${today()}&to=${today()}`,
        ),
        read<{ balances: { paid: number; toRefund: number }[] }>(
          `/customers/${customerId}/summary`,
        ),
      ]);
      const online = accounting.accounts.find(
        ({ account }) => account === DEFAULT_ACCOUNTS.onlinePaymentsAccount,
      );

      return {
        thisMonth: summary.revenueThisMonth,
        total: summary.totalRevenuePaid,
        refunded: report.months.reduce((sum, m) => sum + m.refunded, 0),
        bookedOut: online?.credit ?? 0,
        customer: customer.balances[0].paid,
      };
    };
    const HERE = (amount: number) => ({
      thisMonth: amount,
      total: amount,
      refunded: 0,
      bookedOut: 0,
      customer: amount,
    });
    const GONE = (amount: number) => ({
      thisMonth: 0,
      total: 0,
      refunded: amount,
      bookedOut: amount,
      customer: 0,
    });
    const pendingRefund = async () => {
      const paid = await toRefund();
      test.stripe.nextRefund = 'pending';
      await refund(paid.invoice.id, {
        amount: paid.invoice.amountDue,
        paymentId: paid.paymentId,
      }).expect(201);
      const [{ stripeRefundId }] = await test.prisma.refund.findMany({
        where: { invoiceId: paid.invoice.id },
      });

      return { ...paid, stripeRefundId: stripeRefundId! };
    };

    it('is reserved, and counts only once Stripe confirms it', async () => {
      const { invoice, paymentId, stripeRefundId } = await pendingRefund();
      const { amountDue, customerId, id } = invoice;
      expect(await books(customerId)).toEqual(HERE(amountDue));
      // Reserved: nobody can give the same money back again.
      await refund(id, { amount: amountDue, paymentId }).expect(409);
      await company.admin
        .post(`/invoices/${id}/refunds`, {
          amount: amountDue,
          reason: 'By transfer',
          refundedAt: new Date().toISOString(),
        })
        .expect(409);

      await test.stripe.updateRefund(stripeRefundId, 'succeeded');
      const [event] = test.stripe.events;
      await test.deliverAll();
      await test.deliver(event).expect(200);
      await test.deliver({ ...event, id: 'evt_refund_again' }).expect(200);

      expect(await books(customerId)).toEqual(GONE(amountDue));
      expect((await company.find(id)).refunds).toHaveLength(1);
    });

    it('was never in the books when it fails', async () => {
      const { invoice, stripeRefundId } = await pendingRefund();
      await test.stripe.updateRefund(stripeRefundId, 'failed');
      await test.deliverAll();
      const after = await company.find(invoice.id);

      expect(after.amountPaid).toBe(invoice.amountDue);
      expect(after.refunds[0].canceledAt).not.toBeNull();
      expect(await books(invoice.customerId)).toEqual(HERE(invoice.amountDue));
    });

    it('is booked, then taken back, when it fails after its confirmation', async () => {
      const { invoice, stripeRefundId } = await pendingRefund();
      await test.stripe.updateRefund(stripeRefundId, 'succeeded');
      await test.deliverAll();
      await test.stripe.updateRefund(stripeRefundId, 'failed');
      const [event] = test.stripe.events;
      await test.deliverAll();
      await test.deliver({ ...event, id: 'evt_failed_again' }).expect(200);
      const after = await company.find(invoice.id);

      expect(after.amountPaid).toBe(invoice.amountDue);
      // Both lines are in the journal: an export can have the first one.
      expect(after.refunds).toMatchObject([{ onlineStatus: 'SUCCEEDED' }]);
      expect(after.refunds[0].canceledAt).not.toBeNull();
      expect(await books(invoice.customerId)).toEqual({
        ...HERE(invoice.amountDue),
        bookedOut: invoice.amountDue,
      });
    });

    it('is dated from its confirmation, not from its request', async () => {
      const { invoice, stripeRefundId } = await pendingRefund();
      const requested = new Date(Date.now() - DAYS_AGO * DAY_MS);
      await test.prisma.refund.updateMany({
        where: { stripeRefundId },
        data: { createdAt: requested, refundedAt: requested },
      });
      await test.stripe.updateRefund(stripeRefundId, 'succeeded');
      await test.deliverAll();
      const old = requested.toISOString().slice(0, 10);
      const before = await company.admin
        .get(`/accounting/preview?from=${old}&to=${old}`)
        .expect(200);

      expect((before.body as AccountingPreview).accounts).toEqual([]);
      expect(await books(invoice.customerId)).toEqual(GONE(invoice.amountDue));
    });

    it('never goes back to pending with an older answer', async () => {
      const { invoice, stripeRefundId } = await pendingRefund();
      const created = await test.stripe.emit('refund.created', stripeRefundId);
      test.stripe.events.length = 0;
      // Stripe answers "pending", then confirms before this answer is read.
      test.stripe.beforeAnswer = async ({ method, path }) => {
        if (method === 'GET' && path === 'refunds') {
          test.stripe.beforeAnswer = undefined;
          await test.stripe.updateRefund(stripeRefundId, 'succeeded');
          await test.deliverAll();
        }
      };
      await test.deliver(created).expect(200);

      expect((await company.find(invoice.id)).refunds).toMatchObject([
        { onlineStatus: 'SUCCEEDED', canceledAt: null },
      ]);
    });

    it('is confirmed later when its event could not be handled', async () => {
      const { intentId, invoice, stripeRefundId } = await pendingRefund();
      await test.stripe.updateRefund(stripeRefundId, 'succeeded');
      const [event] = test.stripe.events.splice(0);
      test.stripe.failures.set('GET refunds', 'refuse');
      await test.deliver(event).expect(500);
      expect(await books(invoice.customerId)).toEqual(HERE(invoice.amountDue));
      test.stripe.failures.clear();
      // The event never comes again: the job looks by itself.
      await company.workspace.runJob('collect-payments');

      expect(await books(invoice.customerId)).toEqual(GONE(invoice.amountDue));
      expect(test.stripe.get(intentId).amount_received).toBe(invoice.amountDue);
    });

    it('is not taken for a refund by hand when Stripe cannot say more', async () => {
      const { invoice } = await pendingRefund();
      await test
        .deliver(
          await test.stripe.emit(
            'account.application.deauthorized',
            company.stripeAccountId,
          ),
        )
        .expect(200);
      test.stripe.events.length = 0;
      const after = await company.find(invoice.id);

      expect(after.amountPaid).toBe(invoice.amountDue);
      expect(after.refunds[0].canceledAt).not.toBeNull();
      expect(await books(invoice.customerId)).toEqual(HERE(invoice.amountDue));
    });
  });
});
