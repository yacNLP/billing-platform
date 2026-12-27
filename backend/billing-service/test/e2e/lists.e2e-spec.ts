import { ADDRESS } from '../utils/e2e-legal';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { TestWorkspace, unique } from '../utils/e2e-billing';

type Row = { id: number; [key: string]: unknown };
type Page = { data: Row[]; total: number; totalPages: number };

describe('Lists e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;
  let tenantId: number;

  beforeAll(async () => {
    const testApp = await createE2eApp();
    app = testApp.app;
    prisma = app.get(PrismaService);
    workspace = await TestWorkspace.create(testApp.server);
    ({ tenantId } = await prisma.user.findUniqueOrThrow({
      where: { email: workspace.email },
    }));
  });

  afterAll(async () => {
    await app.close();
  });

  async function get(url: string): Promise<Page> {
    return (await workspace.admin.get(url).expect(200)).body as Page;
  }

  it('shows each customer once across the pages, even created together', async () => {
    const createdAt = new Date();
    await prisma.customer.createMany({
      data: Array.from({ length: 130 }, (_, index) => ({
        tenantId,
        name: 'Same name',
        email: `same_${index}_${unique()}@example.com`,
        createdAt,
      })),
    });

    for (const sort of ['', '&sortBy=name', '&sortBy=createdAt&order=desc']) {
      const ids: number[] = [];

      for (let page = 1; page <= 3; page += 1) {
        const { data } = await get(
          `/customers?page=${page}&pageSize=50${sort}`,
        );
        ids.push(...data.map(({ id }) => id));
      }

      expect(ids).toHaveLength(130);
      expect(new Set(ids).size).toBe(130);
    }
  });

  it('finds a record by its customer, plan, number or reference', async () => {
    const name = `Zebra ${unique()}`;
    const customer = await prisma.customer.create({
      data: { tenantId, name, email: `z_${unique()}@example.com`, ...ADDRESS },
    });
    const planId = await workspace.plan({ name: `Gold ${unique()}` });
    const plan = await prisma.plan.findUniqueOrThrow({ where: { id: planId } });
    const { id } = await workspace.subscribe(planId, {
      customerId: customer.id,
    });
    const other = await workspace.subscribe(await workspace.plan());
    const [invoice] = await workspace.invoices(id);
    await workspace.pay(invoice).expect(201);
    await prisma.payment.updateMany({
      where: { invoiceId: invoice.id },
      data: { providerReference: `VIR-${id}` },
    });
    const search = (url: string, text: string) =>
      get(`${url}?search=${encodeURIComponent(text)}`);

    for (const text of [name.toUpperCase(), plan.name, plan.code, `#${id}`]) {
      const { data } = await search('/subscriptions', text);
      expect(data.map((row) => row.id)).toEqual([id]);
      expect(data[0]).toMatchObject({
        customer: { id: customer.id, name },
        plan: { id: planId, name: plan.name, product: {} },
      });
    }

    for (const text of [name, invoice.invoiceNumber]) {
      const { data } = await search('/invoices', text);
      expect(data).toHaveLength(1);
      expect(data[0]).toMatchObject({
        id: invoice.id,
        customer: { name },
        subscription: { id, plan: { code: plan.code } },
      });
    }

    for (const text of [name, invoice.invoiceNumber, `vir-${id}`]) {
      const { data } = await search('/payments', text);
      expect(data).toHaveLength(1);
      expect(data[0]).toMatchObject({
        invoice: {
          invoiceNumber: invoice.invoiceNumber,
          customer: { name },
        },
      });
    }

    expect((await get('/invoices?status=PAID')).total).toBe(1);
    const both = await get('/invoices?status=ISSUED,PAID');
    expect(both.total).toBe(2);
    expect(both.data.map((row) => (row.subscription as Row).id)).toEqual([
      other.id,
      id,
    ]);
    await workspace.admin.get('/invoices?status=ISSUED,NOPE').expect(400);
  });

  it('never finds the records of another workspace', async () => {
    const outsider = await TestWorkspace.create(app.getHttpServer() as Server);
    const { id } = await workspace.subscribe(await workspace.plan());
    const [invoice] = await workspace.invoices(id);

    for (const url of [
      `/subscriptions?search=%23${id}`,
      `/invoices?search=${invoice.invoiceNumber}`,
      `/payments?search=${invoice.invoiceNumber}`,
    ]) {
      const body: unknown = (await outsider.admin.get(url).expect(200)).body;
      expect((body as Page).total).toBe(0);
    }
  });

  it('adds up all the invoices of a customer', async () => {
    const { id, customerId } = await workspace.subscribe(
      await workspace.plan(),
    );
    const [first] = await workspace.invoices(id);
    await workspace.pay(first).expect(201);
    const day = 24 * 60 * 60 * 1000;
    // More than a page: a sum over a list would miss some.
    await prisma.invoice.createMany({
      data: Array.from({ length: 150 }, (_, index) => ({
        tenantId,
        customerId,
        subscriptionId: id,
        invoiceNumber: `OLD-${index}`,
        status: index < 20 ? ('OVERDUE' as const) : ('ISSUED' as const),
        currency: 'EUR',
        amountDue: 100,
        periodStart: new Date(index * day),
        periodEnd: new Date((index + 1) * day),
        issuedAt: new Date(),
        dueAt: new Date(Date.now() + (index < 30 ? -day : day)),
      })),
    });

    const body: unknown = (
      await workspace.admin.get(`/customers/${customerId}/summary`).expect(200)
    ).body;

    expect(body).toMatchObject({
      subscriptions: 1,
      liveSubscriptions: [{ id, plan: { name: 'Plan' } }],
      invoices: { ISSUED: 130, PAID: 1, VOID: 0, OVERDUE: 20 },
      balances: [{ currency: 'EUR', paid: 1000, due: 15000, overdue: 3000 }],
    });

    const outsider = await TestWorkspace.create(app.getHttpServer() as Server);
    await outsider.admin.get(`/customers/${customerId}/summary`).expect(404);
  });
});
