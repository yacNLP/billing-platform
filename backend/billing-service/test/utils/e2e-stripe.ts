import type { INestApplication } from '@nestjs/common';
import type { OnlinePayment } from '@prisma/client';
import type { Server } from 'http';
import request from 'supertest';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from './e2e-app';
import { TestInvoice, TestWorkspace } from './e2e-billing';
import { PayMethod, StripeSimulator } from './stripe-simulator';

/** The application, connected to the simulator instead of Stripe. */
export class StripeTestApp {
  private constructor(
    readonly app: INestApplication,
    readonly server: Server,
    readonly prisma: PrismaService,
    readonly stripe: StripeSimulator,
  ) {}

  static async start(): Promise<StripeTestApp> {
    const stripe = await new StripeSimulator().start();
    process.env.STRIPE_SECRET_KEY = 'sk_test_simulator';
    process.env.STRIPE_WEBHOOK_SECRET = stripe.webhookSecret;
    process.env.STRIPE_PLATFORM_WEBHOOK_SECRET = stripe.platformWebhookSecret;
    process.env.STRIPE_API_URL = stripe.url;
    const { app, server } = await createE2eApp();

    return new StripeTestApp(app, server, app.get(PrismaService), stripe);
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.stripe.stop();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_PLATFORM_WEBHOOK_SECRET;
    delete process.env.STRIPE_API_URL;
  }

  /** A company that can be paid online. */
  async connected(): Promise<StripeWorkspace> {
    const workspace = await TestWorkspace.create(this.server);
    await workspace.admin.post('/payment-account/onboarding').expect(200);
    const account = await workspace.admin.get('/payment-account').expect(200);
    const { stripeAccountId } = account.body as { stripeAccountId: string };
    await this.stripe.activateAccount(stripeAccountId);
    await this.deliverAll();

    return new StripeWorkspace(this, workspace, stripeAccountId);
  }

  deliver(event: object, secret?: string) {
    const { body, signature } = this.stripe.sign(event, secret);

    return request(this.server)
      .post('/stripe/webhook')
      .set('content-type', 'application/json')
      .set('stripe-signature', signature)
      .send(body);
  }

  /** To the endpoint of the account of RevenueOps. */
  deliverPlatform(event: object, secret = this.stripe.platformWebhookSecret) {
    const { body, signature } = this.stripe.sign(event, secret);

    return request(this.server)
      .post('/stripe/platform-webhook')
      .set('content-type', 'application/json')
      .set('stripe-signature', signature)
      .send(body);
  }

  /** Delivers what the simulator has to say, in its order. */
  async deliverAll(): Promise<void> {
    for (const event of this.stripe.events.splice(0)) {
      await (
        event.account ? this.deliver(event) : this.deliverPlatform(event)
      ).expect(200);
    }
  }

  open(path: '' | '/checkout' | '/pdf' | '/stop-auto-pay', body: object) {
    return request(this.server).post(`/public/invoice${path}`).send(body);
  }
}

export type OpenCheckout = { sessionId: string; token: string };

export class StripeWorkspace {
  constructor(
    private readonly test: StripeTestApp,
    readonly workspace: TestWorkspace,
    readonly stripeAccountId: string,
  ) {}

  get admin() {
    return this.workspace.admin;
  }

  async invoice(): Promise<TestInvoice & { customerId: number }> {
    const { customerId, id } = await this.workspace.subscribe(
      await this.workspace.plan(),
    );
    const [invoice] = await this.workspace.invoices(id);

    return { ...invoice, customerId };
  }

  async token(invoiceId: number): Promise<string> {
    const res = await this.admin
      .post(`/invoices/${invoiceId}/payment-link`)
      .expect(200);

    return (res.body as { url: string }).url.split('#')[1];
  }

  async checkout(
    invoiceId: number,
    savesMethod = false,
  ): Promise<OpenCheckout> {
    const token = await this.token(invoiceId);
    const res = await this.test
      .open('/checkout', { token, savesMethod })
      .expect(200);
    const { url } = res.body as { url: string };

    return { token, sessionId: url.split('/').pop()! };
  }

  /** The customer pays an invoice, and agrees to be charged for the next ones. */
  async payOnline(
    invoiceId: number,
    { method, savesMethod }: { method?: PayMethod; savesMethod?: boolean } = {},
  ): Promise<string> {
    const { sessionId } = await this.checkout(invoiceId, savesMethod);
    const { id } = await this.test.stripe.pay(sessionId, method);
    await this.test.deliverAll();

    return id;
  }

  async find(invoiceId: number): Promise<InvoiceDetails> {
    const res = await this.admin.get(`/invoices/${invoiceId}`).expect(200);
    return res.body as InvoiceDetails;
  }

  attempts(invoiceId: number): Promise<OnlinePayment[]> {
    return this.test.prisma.onlinePayment.findMany({
      where: { invoiceId },
      orderBy: { id: 'asc' },
    });
  }
}

export type InvoiceDetails = TestInvoice & {
  payments: {
    id: number;
    status: string;
    amount: number;
    onlinePayment: { feeAmount: number | null; status: string } | null;
    disputes: { status: string }[];
  }[];
  refunds: {
    id: number;
    amount: number;
    canceledAt: string | null;
    onlineStatus: string | null;
    reason: string;
  }[];
  onlinePayments: { status: string }[];
};
