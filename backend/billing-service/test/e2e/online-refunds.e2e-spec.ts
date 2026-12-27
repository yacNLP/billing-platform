import { TestWorkspace } from '../utils/e2e-billing';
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
});
