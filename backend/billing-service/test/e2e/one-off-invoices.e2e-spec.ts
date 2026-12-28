import { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestInvoice, TestWorkspace } from '../utils/e2e-billing';
import { ADDRESS, chooseVat } from '../utils/e2e-legal';

const day = (offset = 0) =>
  new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);

type Draft = {
  id: number;
  version: number;
  totals: { amountExclTax: number; amountTax: number; amount: number };
};
type Invoice = TestInvoice & {
  subscriptionId: number | null;
  subscription: null;
  amountExclTax: number;
  amountTax: number;
  amountPaid: number;
  amountCredited: number;
  status: string;
  periodStart: string;
  periodEnd: string;
  lines: { id: number; amount: number; vatRate: number }[];
  snapshot: { terms?: string };
};

describe('One-off invoices e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;
  let customerId: number;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    await app.listen(0);
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
    await chooseVat(workspace);
    customerId = await workspace.customer();
  });

  afterAll(() => app.close());

  const website = () => ({
    customerId,
    lines: [
      { description: 'Site internet', quantity: 1, unitAmount: 200_000 },
      {
        description: 'Photos',
        quantity: 3,
        unitAmount: 5_000,
        discountAmount: 1_000,
        vatRate: 1000,
      },
    ],
    serviceStart: day(-10),
    serviceEnd: day(-1),
    dueOn: day(30),
    terms: 'Commande n° 42, 50 % à la livraison',
  });

  const draft = async (overrides: object = {}) =>
    (
      await workspace.admin
        .post('/invoice-drafts', { ...website(), ...overrides })
        .expect(201)
    ).body as Draft;

  const issue = ({ id, version }: Draft) =>
    workspace.admin.post(`/invoice-drafts/${id}/issue`, { version });

  const issued = async (overrides: object = {}) => {
    const { id } = (await issue(await draft(overrides)).expect(201))
      .body as Invoice;
    return read(id);
  };

  const read = async (id: number) =>
    (await workspace.admin.get(`/invoices/${id}`).expect(200)).body as Invoice;

  it('prepares, previews, then issues an invoice without a subscription', async () => {
    const before = await prisma.invoice.count();
    const created = await draft();
    // 2000 + 140 excl. VAT, 400 + 14 of VAT.
    expect(created).toMatchObject({
      version: 1,
      totals: { amountExclTax: 214_000, amountTax: 41_400, amount: 255_400 },
    });

    const pdf = await workspace.admin
      .get(`/invoice-drafts/${created.id}/pdf`)
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    // Nothing is issued, and no number is taken.
    expect(await prisma.invoice.count()).toBe(before);

    const { id } = (await issue(created).expect(201)).body as Invoice;
    const invoice = await read(id);
    expect(invoice).toMatchObject({
      status: 'ISSUED',
      subscriptionId: null,
      subscription: null,
      amountDue: 255_400,
      amountExclTax: 214_000,
      amountTax: 41_400,
      periodStart: `${day(-10)}T00:00:00.000Z`,
      periodEnd: `${day()}T00:00:00.000Z`,
      lines: [
        { amount: 200_000, vatRate: 2000 },
        { amount: 14_000, vatRate: 1000 },
      ],
      snapshot: { terms: 'Commande n° 42, 50 % à la livraison' },
    });
    expect(invoice.invoiceNumber).toMatch(/-000001$/);
    await workspace.admin.get(`/invoice-drafts/${created.id}`).expect(404);
    await workspace.admin.get(`/invoices/${id}/pdf`).expect(200);
  });

  it('issues once when several people click together', async () => {
    const created = await draft();
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => issue(created)),
    );

    expect(answers.filter(({ status }) => status === 201)).toHaveLength(1);
    expect(
      answers.every(({ status }) => [201, 404, 409].includes(status)),
    ).toBe(true);
    expect(await prisma.invoice.count({ where: { customerId } })).toBe(1);
  });

  it('numbers parallel issues and renewals in one sequence', async () => {
    const drafts = await Promise.all([draft(), draft(), draft()]);
    const planId = await workspace.plan();
    await Promise.all([
      ...drafts.map((item) => issue(item).expect(201)),
      workspace.subscribe(planId),
      workspace.subscribe(planId),
    ]);
    const { tenantId } = await prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    const invoices = await prisma.invoice.findMany({
      where: { tenantId },
      orderBy: { id: 'asc' },
    });
    expect(
      invoices.map(({ invoiceNumber }) => invoiceNumber.slice(-6)),
    ).toEqual(['000001', '000002', '000003', '000004', '000005']);
  });

  it('keeps the draft, and the number, when the invoice is refused', async () => {
    await prisma.customer.update({
      where: { id: customerId },
      data: { city: null },
    });
    const created = await draft();
    const refusal = await issue(created).expect(422);
    expect(refusal.body).toMatchObject({ missing: { customer: ['city'] } });
    await workspace.admin.get(`/invoice-drafts/${created.id}`).expect(200);

    await workspace.admin
      .patch(`/customers/${customerId}`, ADDRESS)
      .expect(200);
    const { invoiceNumber } = (await issue(created).expect(201))
      .body as Invoice;
    expect(invoiceNumber).toMatch(/-000001$/);
  });

  it('changes and deletes a draft, one person at a time', async () => {
    const created = await draft({ lines: [] });
    await issue(created).expect(400);
    const path = `/invoice-drafts/${created.id}`;
    const body = { ...website(), version: 1, serviceEnd: undefined };
    const updated = (await workspace.admin.put(path, body).expect(200))
      .body as Draft;
    expect(updated).toMatchObject({
      version: 2,
      serviceEnd: `${day(-10)}T00:00:00.000Z`,
    });
    await workspace.admin.put(path, body).expect(409);
    await issue(created).expect(409);
    await workspace.admin.delete(`${path}?version=1`).expect(409);
    await workspace.admin.delete(`${path}?version=2`).expect(204);
    expect((await workspace.admin.get('/invoice-drafts')).body).toEqual([]);
  });

  it('refuses what cannot be billed', async () => {
    const send = (overrides: object) =>
      workspace.admin.post('/invoice-drafts', { ...website(), ...overrides });
    const line = { description: 'X', quantity: 1, unitAmount: 100 };

    await send({ customerId: 999_999_999 }).expect(400);
    await send({ lines: [{ ...line, discountAmount: 100 }] }).expect(400);
    await send({ lines: [{ ...line, unitAmount: 0 }] }).expect(400);
    await send({ lines: Array(101).fill(line) }).expect(400);
    await send({ serviceEnd: day(-20) }).expect(400);
    await send({ issuedOn: day(), dueOn: day(-1) }).expect(400);
    await send({ terms: 'x'.repeat(1001) }).expect(400);

    await issue(await draft({ issuedOn: day(2) })).expect(400);
    await issue(await draft({ dueOn: day(-1) })).expect(400);
    await issue(await draft()).expect(201);
    // The numbers follow the dates.
    await issue(await draft({ issuedOn: day(-3) })).expect(409);
  });

  it('is for the members who manage the invoices, of this company', async () => {
    const created = await draft();
    const other = await TestWorkspace.create(app.getHttpServer() as Server);
    const path = `/invoice-drafts/${created.id}`;
    await other.admin.get(path).expect(404);
    await other.admin.get(`${path}/pdf`).expect(404);
    await other.admin.put(path, { ...website(), version: 1 }).expect(404);
    await other.admin.delete(`${path}?version=1`).expect(404);
    await other.admin.post(`${path}/issue`, { version: 1 }).expect(404);
    await other.admin.post('/invoice-drafts', website()).expect(400);

    const { email } = await workspace.addMember('USER');
    const member = await workspace.loginAs(email);
    await member.get('/invoice-drafts').expect(403);
    await member.post(`${path}/issue`, { version: 1 }).expect(403);
  });

  it('is paid in two times, credited and refunded like the others', async () => {
    const invoice = await issued();
    const pay = (amount: number, remainingAfter: number) =>
      workspace.admin.post('/payments', {
        invoiceId: invoice.id,
        amount,
        currency: 'EUR',
        status: 'SUCCESS',
        paidAt: new Date().toISOString(),
        remainingAfter,
      });

    await pay(55_400, 200_000).expect(201);
    expect(await read(invoice.id)).toMatchObject({
      status: 'ISSUED',
      amountPaid: 55_400,
    });
    await pay(200_000, 0).expect(201);
    expect((await read(invoice.id)).status).toBe('PAID');

    await workspace.admin
      .post(`/invoices/${invoice.id}/credit-notes`, {
        reason: 'Photos refusées',
        lines: [{ invoiceLineId: invoice.lines[1].id, amount: 14_000 }],
        remainingAfter: -15_400,
      })
      .expect(201);
    await workspace.admin
      .post(`/invoices/${invoice.id}/refunds`, {
        refundedAt: new Date().toISOString(),
        amount: 15_400,
        reason: 'Photos refusées',
        remainingAfter: 0,
      })
      .expect(201);
    expect(await read(invoice.id)).toMatchObject({
      amountCredited: 15_400,
      amountPaid: 240_000,
    });
  });

  it('is revenue, but never recurring revenue', async () => {
    const summary = async () =>
      (await workspace.admin.get('/analytics/summary').expect(200))
        .body as Record<string, unknown>;
    await workspace.subscribe(await workspace.plan());
    const before = await summary();
    const invoice = await issued();
    const after = await summary();

    const recurring = (value: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(value).filter(([key]) => /mrr|arr|subscr/i.test(key)),
      );
    expect(Object.keys(recurring(before)).length).toBeGreaterThan(1);
    expect(recurring(after)).toEqual(recurring(before));

    const revenue = await workspace.admin
      .get(
        `/analytics/revenue?from=${day().slice(0, 7)}&to=${day().slice(0, 7)}`,
      )
      .expect(200);
    expect(JSON.stringify(revenue.body)).toContain('215000');
    expect(invoice.amountExclTax).toBe(214_000);
  });

  it('becomes overdue, without touching a subscription', async () => {
    const invoice = await issued();
    const subscription = await workspace.subscribe(await workspace.plan(), {
      customerId,
    });
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: { dueAt: new Date(Date.now() - DAY_MS) },
    });
    for (const job of [
      'mark-overdue-invoices',
      'update-past-due-subscriptions',
      'renew-due-subscriptions',
    ]) {
      await workspace.admin.post(`/admin/jobs/${job}`).expect(201);
    }

    expect((await read(invoice.id)).status).toBe('OVERDUE');
    expect(await workspace.subscription(subscription.id)).toMatchObject({
      status: 'ACTIVE',
    });
    const { data } = (
      await workspace.admin.get('/invoices?status=OVERDUE').expect(200)
    ).body as { data: Invoice[] };
    expect(data).toMatchObject([{ id: invoice.id, subscription: null }]);
    await workspace.pay(await read(invoice.id)).expect(201);
  });

  it('reaches the exports and the electronic invoice', async () => {
    const invoice = await issued();
    const csv = await workspace.admin.get('/exports/invoices').expect(200);
    expect(csv.text ?? (csv.body as Buffer).toString()).toContain(
      invoice.invoiceNumber,
    );
    const entries = await workspace.admin
      .get(`/accounting/preview?from=${day()}&to=${day()}`)
      .expect(200);
    expect(entries.body).toMatchObject({ entries: 1, total: 255_400 });
  });

  it('erases the drafts of an anonymized customer', async () => {
    await draft();
    const { email } = await prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    await workspace.admin
      .post(`/customers/${customerId}/anonymize`, { email })
      .expect(200);
    expect(await prisma.invoiceDraft.count({ where: { customerId } })).toBe(0);
  });
});
