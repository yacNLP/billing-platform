import type { TestInvoice } from '../utils/e2e-billing';
import { DAY_MS } from '../utils/e2e-billing';
import { Mailbox } from '../utils/e2e-mailbox';
import { waitFor } from '../utils/e2e-wait';
import { StripeTestApp, StripeWorkspace } from '../utils/e2e-stripe';
import { AutomaticCollectionService } from '../../src/online-payments/automatic-collection.service';
import { TenantWork } from '../../src/common/tenant/tenant-work';

jest.setTimeout(60_000);

/** With the simulator of test/utils, not with Stripe. */
describe('Automatic collection (e2e)', () => {
  let test: StripeTestApp;

  beforeAll(async () => {
    test = await StripeTestApp.start();
  });

  afterAll(() => test.stop());

  /** A customer who agreed, and their next invoice, due now. */
  const withDueInvoice = async (): Promise<{
    company: StripeWorkspace;
    invoice: TestInvoice;
    customerId: number;
    subscriptionId: number;
  }> => {
    const company = await test.connected();
    const plan = await company.workspace.plan();
    const subscription = await company.workspace.subscribe(plan);
    const [first] = await company.workspace.invoices(subscription.id);
    await company.payOnline(first.id, { savesMethod: true });
    // The next period starts today.
    const start = new Date(subscription.currentPeriodStart).getTime();
    const end = new Date(subscription.currentPeriodEnd).getTime();
    await test.prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        currentPeriodStart: new Date(2 * start - end),
        currentPeriodEnd: new Date(start),
      },
    });
    await test.prisma.invoice.update({
      where: { id: first.id },
      data: {
        periodStart: new Date(2 * start - end),
        periodEnd: new Date(start),
      },
    });
    await company.workspace.runJob('renew-due-subscriptions');
    const invoices = await company.workspace.invoices(subscription.id);
    expect(invoices).toHaveLength(2);
    await test.prisma.invoice.update({
      where: { id: invoices[1].id },
      data: { dueAt: new Date(Date.now() - 1000) },
    });

    return {
      company,
      invoice: invoices[1],
      customerId: subscription.customerId,
      subscriptionId: subscription.id,
    };
  };
  const collectOn = async (company: StripeWorkspace, days: number) => {
    const { tenantId } = await test.prisma.stripeAccount.findUniqueOrThrow({
      where: { stripeAccountId: company.stripeAccountId },
    });
    const service = await test.app
      .get(TenantWork)
      .resolve(AutomaticCollectionService, tenantId);

    return service.run(new Date(Date.now() + days * DAY_MS));
  };
  const charges = (company: StripeWorkspace) =>
    test.stripe
      .callsTo('POST', 'payment_intents')
      .filter(({ account }) => account === company.stripeAccountId);

  it('charges a due invoice once, even with two jobs together', async () => {
    const { company, invoice } = await withDueInvoice();
    await Promise.all([collectOn(company, 0), collectOn(company, 0)]);
    await collectOn(company, 0);
    await test.deliverAll();
    const paid = await company.find(invoice.id);

    expect(charges(company)).toHaveLength(1);
    expect(charges(company)[0].body).toMatchObject({
      amount: String(invoice.amountDue),
      confirm: 'true',
      off_session: 'true',
    });
    expect(paid.status).toBe('PAID');
    expect(paid.amountPaid).toBe(invoice.amountDue);
  });

  it('charges nothing before the due date, nor without an agreement', async () => {
    const { company, customerId, invoice } = await withDueInvoice();
    await test.prisma.invoice.update({
      where: { id: invoice.id },
      data: { dueAt: new Date(Date.now() + DAY_MS) },
    });
    await collectOn(company, 0);
    await company.admin.delete(`/customers/${customerId}/auto-pay`).expect(204);
    await collectOn(company, 2);

    expect(charges(company)).toHaveLength(0);
  });

  it('lets the customer stop it from the page of an invoice', async () => {
    const { company, customerId, invoice } = await withDueInvoice();
    const token = await company.token(invoice.id);
    const before = await test.open('', { token }).expect(200);
    await test.open('/stop-auto-pay', { token }).expect(204);
    const after = await company.admin
      .get(`/customers/${customerId}/auto-pay`)
      .expect(200);
    await collectOn(company, 0);

    expect(before.body).toMatchObject({
      autoPay: { isEnabled: true, method: 'visa 4242' },
    });
    expect(after.body).toMatchObject({
      isAutoPayEnabled: false,
      paymentMethodLabel: null,
    });
    expect(charges(company)).toHaveLength(0);
  });

  it('tries again after 3 then 5 days, and no more', async () => {
    const { company, invoice } = await withDueInvoice();
    const refuseOn = async (days: number) => {
      test.stripe.nextCharge = 'insufficient_funds';
      await collectOn(company, days);
      test.stripe.nextCharge = undefined;
    };
    await refuseOn(0);
    await refuseOn(2);
    expect(charges(company)).toHaveLength(1);
    await refuseOn(3.1);
    expect(charges(company)).toHaveLength(2);
    await refuseOn(4);
    expect(charges(company)).toHaveLength(2);
    await refuseOn(5.1);
    expect(charges(company)).toHaveLength(3);
    await refuseOn(30);
    expect(charges(company)).toHaveLength(3);

    const failed = await company.find(invoice.id);
    expect(failed.amountPaid).toBe(0);
    expect(failed.payments.map(({ status }) => status)).toEqual([
      'FAILED',
      'FAILED',
      'FAILED',
    ]);
    // The customer can still pay with another card, which starts again.
    await company.payOnline(invoice.id, { savesMethod: true });
    expect((await company.find(invoice.id)).status).toBe('PAID');
  });

  it('tells the customer once, with a link to pay in another way', async () => {
    const { company, customerId, invoice } = await withDueInvoice();
    const { email } = await test.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    process.env.EMAIL_MODE = 'resend';
    const mailbox = new Mailbox(test.app);
    test.stripe.nextCharge = 'expired_card';
    await collectOn(company, 0);
    await waitFor(() => expect(mailbox.to(email)).toHaveLength(1));
    // The event says the same thing again.
    await test.deliver(
      await test.stripe.emit(
        'payment_intent.payment_failed',
        (await company.attempts(invoice.id))[0].paymentIntentId!,
      ),
    );
    test.stripe.events.length = 0;
    process.env.EMAIL_MODE = 'noop';
    const [message] = mailbox.to(email);

    expect(mailbox.to(email)).toHaveLength(1);
    expect(message.subject).toContain('a échoué');
    expect(message.text).toContain(`/pay#${await company.token(invoice.id)}`);
  });

  it('does not insist with a stolen card', async () => {
    const { company } = await withDueInvoice();
    test.stripe.nextCharge = 'stolen_card';
    await collectOn(company, 0);
    await collectOn(company, 10);

    expect(charges(company)).toHaveLength(1);
  });

  it('never charges twice after an interrupted answer', async () => {
    const { company, invoice } = await withDueInvoice();
    test.stripe.failures.set('POST payment_intents', 'lose_answer');
    const interrupted = await collectOn(company, 0);
    test.stripe.failures.clear();
    expect(interrupted.failed).toBe(1);
    const [, attempt] = await test.prisma.onlinePayment.findMany({
      where: { stripeAccountId: company.stripeAccountId },
      orderBy: { id: 'asc' },
    });
    expect(attempt).toMatchObject({ status: 'OPEN', paymentIntentId: null });
    // The next day, when Stripe has forgotten the idempotency key.
    const yesterday = new Date(Date.now() - DAY_MS);
    await test.prisma.onlinePayment.update({
      where: { id: attempt.id },
      data: { createdAt: yesterday, updatedAt: yesterday },
    });
    const before = charges(company).length;
    await collectOn(company, 0);

    expect(charges(company)).toHaveLength(before);
    expect((await company.find(invoice.id)).amountPaid).toBe(invoice.amountDue);
    test.stripe.events.length = 0;
  });

  it('finds a payment whose events never came', async () => {
    const company = await test.connected();
    const invoice = await company.invoice();
    const { sessionId } = await company.checkout(invoice.id);
    await test.stripe.pay(sessionId);
    test.stripe.events.length = 0;
    await company.workspace.runJob('collect-payments');

    expect((await company.find(invoice.id)).status).toBe('PAID');
  });

  it('does not mark late, nor charge again, a debit on its way', async () => {
    const { company, invoice, subscriptionId } = await withDueInvoice();
    test.stripe.nextCharge = 'processing';
    await collectOn(company, 0);
    await company.workspace.runJob('mark-overdue-invoices');
    await collectOn(company, 1);

    expect((await company.find(invoice.id)).status).toBe('ISSUED');
    expect(charges(company)).toHaveLength(1);
    const { status } = await company.workspace.subscription(subscriptionId);
    expect(status).toBe('ACTIVE');
  });

  it('erases at Stripe a customer who is anonymized, later if needed', async () => {
    const company = await test.connected();
    const { customerId, id } = await company.invoice();
    await company.payOnline(id, { savesMethod: true });
    const token = await company.token(id);
    const { stripeCustomerId } =
      await test.prisma.stripeCustomer.findUniqueOrThrow({
        where: { customerId },
      });
    await test.prisma.subscription.updateMany({
      where: { customerId },
      data: { status: 'CANCELED', endedAt: new Date() },
    });
    const { email } = await test.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    test.stripe.failures.set(`DELETE customers/${stripeCustomerId}`, 'refuse');
    await company.admin
      .post(`/customers/${customerId}/anonymize`, { email })
      .expect(200);
    expect(test.stripe.get(stripeCustomerId)).toBeDefined();
    test.stripe.failures.clear();
    await company.workspace.runJob('collect-payments');

    expect(() => test.stripe.get(stripeCustomerId)).toThrow();
    expect(
      await test.prisma.stripeCustomer.count({ where: { customerId } }),
    ).toBe(0);
    await test.open('', { token }).expect(404);
  });

  describe('an attempt interrupted before Stripe knew it', () => {
    /** Reserved, then the process stopped before it asked Stripe. */
    const interrupted = async (minutesAgo = 60) => {
      const due = await withDueInvoice();
      const at = new Date(Date.now() - minutesAgo * 60_000);
      const { tenantId } = await test.prisma.invoice.findUniqueOrThrow({
        where: { id: due.invoice.id },
      });
      const attempt = await test.prisma.onlinePayment.create({
        data: {
          tenantId,
          invoiceId: due.invoice.id,
          origin: 'AUTOMATIC',
          amount: due.invoice.amountDue,
          currency: 'EUR',
          stripeAccountId: due.company.stripeAccountId,
          createdAt: at,
          updatedAt: at,
        },
      });

      return { ...due, attempt };
    };
    const payByHand = (
      company: StripeWorkspace,
      { id, amountDue }: TestInvoice,
      amount: number,
    ) =>
      company.admin
        .post('/payments', {
          invoiceId: id,
          status: 'SUCCESS',
          amount,
          currency: 'EUR',
          paidAt: new Date().toISOString(),
          remainingAfter: amountDue - amount,
        })
        .expect(201);
    const credit = async (
      company: StripeWorkspace,
      { id, amountDue }: TestInvoice,
      amount: number,
    ) => {
      const line = await test.prisma.invoiceLine.findFirstOrThrow({
        where: { invoiceId: id },
      });
      await company.admin
        .post(`/invoices/${id}/credit-notes`, {
          reason: 'Commercial gesture',
          lines: [{ invoiceLineId: line.id, amount }],
          remainingAfter: amountDue - amount,
        })
        .expect(201);
    };
    const amounts = (company: StripeWorkspace) =>
      charges(company).map(({ body }) => Number(body.amount));

    it('asks for the whole invoice when nothing changed', async () => {
      const { company, invoice } = await interrupted();
      await collectOn(company, 0);

      expect(amounts(company)).toEqual([invoice.amountDue]);
      expect((await company.find(invoice.id)).status).toBe('PAID');
    });

    it.each([
      ['a payment', payByHand],
      ['a credit note', credit],
    ])('asks only for what remains after %s', async (_, reduce) => {
      const { company, invoice, attempt } = await interrupted();
      const part = Math.round(invoice.amountDue * 0.4);
      await reduce(company, invoice, part);
      await collectOn(company, 0);
      await collectOn(company, 0);

      expect(amounts(company)).toEqual([invoice.amountDue - part]);
      expect((await company.find(invoice.id)).status).toBe('PAID');
      expect(
        await test.prisma.onlinePayment.findUnique({
          where: { id: attempt.id },
        }),
      ).toMatchObject({ status: 'CANCELED', paymentIntentId: null });
    });

    it.each([
      ['a payment', payByHand],
      ['a credit note', credit],
    ])('asks for nothing after %s of the whole', async (_, reduce) => {
      const { company, invoice } = await interrupted();
      await reduce(company, invoice, invoice.amountDue);
      await collectOn(company, 0);

      expect(amounts(company)).toEqual([]);
    });

    it('still finds the money that Stripe took before the payment by hand', async () => {
      const { company, invoice } = await withDueInvoice();
      test.stripe.failures.set('POST payment_intents', 'lose_answer');
      await collectOn(company, 0);
      test.stripe.failures.clear();
      test.stripe.events.length = 0;
      const asked = charges(company).length;
      await payByHand(company, invoice, invoice.amountDue);
      const early = await collectOn(company, 0);
      const [attempt] = await company.attempts(invoice.id);
      // Too soon: the request may still be on its way.
      expect(early.updated).toBe(0);
      expect(attempt.status).toBe('OPEN');
      const at = new Date(Date.now() - 3_600_000);
      await test.prisma.onlinePayment.update({
        where: { id: attempt.id },
        data: { createdAt: at, updatedAt: at },
      });
      await collectOn(company, 0);

      expect(charges(company)).toHaveLength(asked);
      // Both are real: the action center then asks to give one back.
      expect((await company.find(invoice.id)).amountPaid).toBe(
        2 * invoice.amountDue,
      );
    });

    it('leaves alone an attempt that another process is sending', async () => {
      const { company, invoice, attempt } = await interrupted(0);
      await payByHand(company, invoice, Math.round(invoice.amountDue * 0.4));
      await collectOn(company, 0);

      expect(amounts(company)).toEqual([]);
      expect(
        await test.prisma.onlinePayment.findUnique({
          where: { id: attempt.id },
        }),
      ).toMatchObject({ status: 'OPEN' });
    });

    it('asks once for the right amount, with two jobs and a payment together', async () => {
      const { company, invoice } = await interrupted();
      const part = Math.round(invoice.amountDue * 0.4);
      await Promise.all([
        collectOn(company, 0),
        payByHand(company, invoice, part).catch(() => undefined),
        collectOn(company, 0),
      ]);
      await collectOn(company, 0);
      const asked = new Set(
        charges(company).map(({ idempotencyKey }) => idempotencyKey),
      );
      const { amountPaid } = await company.find(invoice.id);

      expect(asked.size).toBe(1);
      // The payment came before the request, was refused after it, or crossed it.
      expect([invoice.amountDue, invoice.amountDue + part]).toContain(
        amountPaid,
      );
    });

    it('asks nothing on an account that the company left', async () => {
      const { company } = await interrupted();
      await test.prisma.stripeAccount.updateMany({
        where: { stripeAccountId: company.stripeAccountId },
        data: { chargesEnabled: false },
      });
      await collectOn(company, 0);

      expect(amounts(company)).toEqual([]);
    });
  });

  it('opens no page for an amount that was paid while it was prepared', async () => {
    const company = await test.connected();
    const invoice = await company.invoice();
    const token = await company.token(invoice.id);
    // Stripe answers only once the payment by hand is written.
    test.stripe.beforeAnswer = async ({ method, path }) => {
      if (method === 'POST' && path === 'checkout/sessions') {
        test.stripe.beforeAnswer = undefined;
        await company.workspace.pay(invoice);
      }
    };
    await test.open('/checkout', { token, savesMethod: false }).expect(409);
    const [attempt] = await company.attempts(invoice.id);
    const [{ body }] = test.stripe
      .callsTo('POST', 'checkout/sessions')
      .filter(({ account }) => account === company.stripeAccountId);

    expect(attempt.status).toBe('CANCELED');
    expect(body.client_reference_id).toBe(attempt.reference);
    expect(test.stripe.sessionOf(attempt.reference).status).toBe('expired');
  });
});
