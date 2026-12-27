import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import type { EInvoiceResponse } from '../../src/e-invoicing/dto/e-invoicing-response.dto';
import { EInvoicingSimulator } from './e-invoicing-simulator';
import { createE2eApp } from './e2e-app';
import { TestInvoice, TestWorkspace, unique } from './e2e-billing';
import { BUYER, chooseVat } from './e2e-legal';

const SETTINGS = [
  'EINVOICING_PLATFORM_NAME',
  'EINVOICING_API_URL',
  'EINVOICING_TOKEN_URL',
  'EINVOICING_SECRET_KEY',
];

/** The application, connected to the simulator instead of a platform. */
export class EInvoicingTestApp {
  private constructor(
    readonly app: INestApplication,
    readonly server: Server,
    readonly prisma: PrismaService,
    readonly platform: EInvoicingSimulator,
  ) {}

  static async start(): Promise<EInvoicingTestApp> {
    const platform = await new EInvoicingSimulator().start();
    process.env.EINVOICING_PLATFORM_NAME = 'Simulator';
    process.env.EINVOICING_API_URL = `${platform.url}/flow`;
    process.env.EINVOICING_TOKEN_URL = `${platform.url}/token`;
    process.env.EINVOICING_SECRET_KEY = Buffer.alloc(32, 7).toString('base64');
    const { app, server } = await createE2eApp();

    return new EInvoicingTestApp(app, server, app.get(PrismaService), platform);
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.platform.stop();
    SETTINGS.forEach((name) => delete process.env[name]);
  }

  /** A company whose documents go to the platform. */
  async connected(
    options: {
      settings?: Record<string, unknown>;
      isAutomatic?: boolean;
    } = {},
  ): Promise<EInvoicingWorkspace> {
    const workspace = await TestWorkspace.create(this.server);
    await chooseVat(workspace, options.settings);
    const clientId = `client-${unique()}`;
    this.platform.clients.set(clientId, 'client-secret');
    await workspace.admin
      .put('/e-invoicing/account', {
        clientId,
        clientSecret: 'client-secret',
        isAutomatic: options.isAutomatic ?? true,
      })
      .expect(200);

    return new EInvoicingWorkspace(this, workspace, clientId);
  }
}

export class EInvoicingWorkspace {
  constructor(
    private readonly test: EInvoicingTestApp,
    readonly workspace: TestWorkspace,
    readonly clientId: string,
  ) {}

  get admin() {
    return this.workspace.admin;
  }

  /** An invoice of 99.00 without VAT. */
  async invoice(
    buyer: Record<string, unknown> = {},
    amount = 9900,
  ): Promise<TestInvoice> {
    const customer = await this.admin
      .post('/customers', {
        name: 'Client',
        email: `client_${unique()}@example.com`,
        ...BUYER,
        ...buyer,
      })
      .expect(201);
    const { id } = await this.workspace.subscribe(
      await this.workspace.plan({ amount }),
      { customerId: (customer.body as { id: number }).id },
    );
    const [invoice] = await this.workspace.invoices(id);

    return invoice;
  }

  async exchange(): Promise<{ updated: number; failed: number }> {
    return (await this.workspace.runJob('exchange-e-invoices')) as {
      updated: number;
      failed: number;
    };
  }

  /** An invoice that the platform has. */
  async deposited(buyer?: Record<string, unknown>): Promise<TestInvoice> {
    const invoice = await this.invoice(buyer);
    await this.admin
      .post(`/e-invoicing/invoices/${invoice.id}/send`)
      .expect(200);
    await this.exchange();

    return invoice;
  }

  async read(
    id: number,
    kind: 'invoices' | 'credit-notes' = 'invoices',
  ): Promise<EInvoiceResponse> {
    const answer = await this.admin
      .get(`/e-invoicing/${kind}/${id}`)
      .expect(200);
    return answer.body as EInvoiceResponse;
  }

  async credit(invoiceId: number, body: object = {}): Promise<number> {
    const res = await this.admin
      .post(`/invoices/${invoiceId}/credit-notes`, {
        reason: 'Erreur',
        ...body,
      })
      .expect(201);
    return (res.body as { id: number }).id;
  }

  sent(type?: 'CustomerInvoice' | 'CustomerInvoiceLC') {
    return this.test.platform.sentBy(this.clientId, type);
  }

  report(
    { invoiceNumber }: TestInvoice,
    code: number,
    options: Parameters<EInvoicingSimulator['report']>[3] = {},
  ) {
    return this.test.platform.report(
      this.clientId,
      invoiceNumber,
      code,
      options,
    );
  }

  /** As if the time of the next attempt had come. */
  async forgetDelays(): Promise<void> {
    await this.test.prisma.eInvoiceFlow.updateMany({
      where: { tenant: { eInvoicingAccount: { clientId: this.clientId } } },
      data: { runAfter: new Date() },
    });
  }
}
