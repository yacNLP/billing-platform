import { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { periodText } from '../../src/invoices/issue-invoice';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestInvoice, TestWorkspace } from '../utils/e2e-billing';
import { BUYER, chooseVat, SELLER } from '../utils/e2e-legal';

type Line = { id: number; amount: number; vatRate: number | null };
type Invoice = TestInvoice & {
  amountExclTax: number | null;
  amountTax: number | null;
  amountCredited: number;
  paidAt: string | null;
  voidedAt: string | null;
  lines: Line[];
  creditNotes: { id: number; creditNoteNumber: string; amount: number }[];
  payments: { id: number; amount: number; canceledAt: string | null }[];
  refunds: { id: number }[];
  snapshot: {
    seller: Record<string, string | null>;
    buyer: Record<string, string | null>;
    vatRegime: string | null;
  };
};
type Created = { id: number };

const today = () => new Date().toISOString();

describe('Professional invoicing e2e', () => {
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

  async function read(id: number): Promise<Invoice> {
    const res = await workspace.admin.get(`/invoices/${id}`).expect(200);
    return res.body as Invoice;
  }

  /** The first invoice of a new subscription to a plan of 10.00. */
  async function bill(): Promise<Invoice> {
    const subscription = await workspace.subscribe(await workspace.plan());
    const [invoice] = await workspace.invoices(subscription.id);
    return read(invoice.id);
  }

  /** An invoice with chosen lines, for the period after the first one. */
  async function billLines(lines: unknown[]): Promise<Invoice> {
    const subscription = await workspace.subscribe(await workspace.plan());
    const start = Date.parse(subscription.currentPeriodEnd);
    const res = await workspace.admin
      .post('/invoices', {
        subscriptionId: subscription.id,
        customerId: subscription.customerId,
        lines,
        periodStart: new Date(start).toISOString(),
        periodEnd: new Date(start + 30 * DAY_MS).toISOString(),
        dueAt: new Date(Date.now() + 30 * DAY_MS).toISOString(),
      })
      .expect(201);
    return read((res.body as Created).id);
  }

  const pay = (id: number, amount: number, remainingAfter?: number) =>
    workspace.admin.post('/payments', {
      invoiceId: id,
      status: 'SUCCESS',
      amount,
      currency: 'EUR',
      paidAt: today(),
      remainingAfter,
    });
  const credit = (id: number, body: Record<string, unknown> = {}) =>
    workspace.admin.post(`/invoices/${id}/credit-notes`, {
      reason: 'Billing error',
      ...body,
    });
  const refund = (id: number, amount: number, more = {}) =>
    workspace.admin.post(`/invoices/${id}/refunds`, {
      amount,
      refundedAt: today(),
      reason: 'Paid twice',
      ...more,
    });
  const pdf = async (url: string): Promise<Buffer> =>
    (
      await workspace.admin
        .get(url)
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => done(null, Buffer.concat(chunks)));
        })
        .expect(200)
    ).body as Buffer;

  describe('legal identity', () => {
    const put = (body: Record<string, unknown>) =>
      workspace.admin.put('/tenant-settings', { ...SELLER, ...body });

    it('needs the identity of the company before a VAT regime', async () => {
      await put({ vatRegime: 'STANDARD', siren: '' }).expect(400);
      await put({ vatRegime: 'STANDARD', vatNumber: '' }).expect(400);
      await put({ vatRegime: 'EXEMPT', city: ' ' }).expect(400);
      await put({ siren: '303265046' }).expect(400);
      await put({ vatRegime: null }).expect(400);
      const res = await put({ vatRegime: 'EXEMPT', vatNumber: '' }).expect(200);
      expect(res.body).toMatchObject({
        siren: '303265045',
        vatRegime: 'EXEMPT',
        vatRate: 2000,
      });

      // The previous dashboard does not know these fields, and keeps them.
      const { vatRegime } = (
        await workspace.admin
          .put('/tenant-settings', { ...SELLER, siren: undefined })
          .expect(200)
      ).body as { vatRegime: string };
      expect(vatRegime).toBe('EXEMPT');
    });

    it('checks the identity of the customers', async () => {
      const id = await workspace.customer();
      const patch = (body: unknown) =>
        workspace.admin.patch(`/customers/${id}`, body);

      await patch({ siren: '123456789' }).expect(400);
      await patch({ vatNumber: 'FR41303265045' }).expect(400);
      await patch({ country: 'XX' }).expect(400);
      await patch({ locale: 'de' }).expect(400);
      await patch({ vatTreatment: null }).expect(400);
      await patch({ vatTreatment: 'REVERSE_CHARGE' }).expect(400);
      await patch({
        vatTreatment: 'REVERSE_CHARGE',
        vatNumber: 'FR40303265045',
      }).expect(400);
      const res = await patch({
        ...BUYER,
        vatTreatment: 'REVERSE_CHARGE',
        vatNumber: 'de 123 456 789',
        addressLine2: '  ',
      }).expect(200);
      expect(res.body).toMatchObject({
        siren: '732829320',
        vatNumber: 'DE123456789',
        addressLine2: null,
      });
      // The number cannot be removed while the reverse charge needs it.
      await patch({ vatNumber: '' }).expect(400);
    });
  });

  describe('lines and VAT', () => {
    it('bills as before until the company chooses a regime', async () => {
      const invoice = await bill();
      expect(invoice).toMatchObject({
        amountDue: 1000,
        amountExclTax: null,
        amountTax: null,
      });
      expect(invoice.lines).toMatchObject([{ amount: 1000, vatRate: null }]);
    });

    it('adds the VAT to the price of the plan, as its preview announced', async () => {
      await chooseVat(workspace);
      const planId = await workspace.plan();
      const subscription = await workspace.subscribe(planId);
      const [first] = await workspace.invoices(subscription.id);
      expect(first).toMatchObject({
        amountDue: 1200,
        amountExclTax: 1000,
        amountTax: 200,
      });

      const start = new Date(Date.now() - 31 * DAY_MS);
      const end = new Date(Date.now() - DAY_MS);
      await prisma.subscription.update({
        where: { id: subscription.id },
        data: { currentPeriodStart: start, currentPeriodEnd: end },
      });
      await prisma.invoice.updateMany({
        where: { subscriptionId: subscription.id },
        data: { periodStart: start, periodEnd: end },
      });
      const preview = await workspace.admin
        .get('/admin/jobs/renew-due-subscriptions/preview')
        .expect(200);
      expect((preview.body as { totals: unknown }).totals).toEqual([
        { currency: 'EUR', amount: 1200, invoices: 1 },
      ]);
      await workspace.runJob('renew-due-subscriptions');
      expect(await workspace.invoices(subscription.id)).toMatchObject([
        { amountDue: 1200 },
        { amountDue: 1200 },
      ]);
    });

    it('refuses a confirmed catch-up whose VAT changed since', async () => {
      await chooseVat(workspace);
      const subscription = await workspace.subscribe(await workspace.plan());
      const start = new Date(Date.now() - 100 * DAY_MS);
      const end = new Date(Date.now() - 70 * DAY_MS);
      await prisma.subscription.update({
        where: { id: subscription.id },
        data: { currentPeriodStart: start, currentPeriodEnd: end },
      });
      await prisma.invoice.updateMany({
        where: { subscriptionId: subscription.id },
        data: { periodStart: start, periodEnd: end },
      });
      const { confirmation } = (
        await workspace.admin
          .get('/admin/jobs/renew-due-subscriptions/preview')
          .expect(200)
      ).body as { confirmation: string };
      await chooseVat(workspace, { vatRate: 1000 });
      await workspace.admin
        .post('/admin/jobs/renew-due-subscriptions', {
          catchUpConfirmation: confirmation,
        })
        .expect(409);
      expect(await workspace.invoices(subscription.id)).toHaveLength(1);
    });

    it('computes several rates, and none abroad or without VAT', async () => {
      await chooseVat(workspace);
      const invoice = await billLines([
        { description: 'Conseil', quantity: 3, unitAmount: 333 },
        { description: 'Livre', quantity: 1, unitAmount: 1000, vatRate: 550 },
      ]);
      expect(invoice).toMatchObject({
        amountExclTax: 1999,
        amountTax: 255,
        amountDue: 2254,
      });

      const customerId = await workspace.customer();
      await workspace.admin
        .patch(`/customers/${customerId}`, {
          vatTreatment: 'REVERSE_CHARGE',
          vatNumber: 'DE123456789',
        })
        .expect(200);
      const abroad = await workspace.subscribe(await workspace.plan(), {
        customerId,
      });
      expect(await workspace.invoices(abroad.id)).toMatchObject([
        { amountDue: 1000, amountTax: 0 },
      ]);

      await chooseVat(workspace, { vatRegime: 'EXEMPT' });
      expect(await bill()).toMatchObject({ amountDue: 1000, amountTax: 0 });
    });

    it('refuses ambiguous or invalid amounts', async () => {
      const subscription = await workspace.subscribe(await workspace.plan());
      const start = Date.parse(subscription.currentPeriodEnd);
      const line = { description: 'Conseil', quantity: 1, unitAmount: 100 };
      const send = (body: Record<string, unknown>) =>
        workspace.admin.post('/invoices', {
          subscriptionId: subscription.id,
          customerId: subscription.customerId,
          periodStart: new Date(start).toISOString(),
          periodEnd: new Date(start + 30 * DAY_MS).toISOString(),
          dueAt: new Date(Date.now() + 30 * DAY_MS).toISOString(),
          ...body,
        });

      await send({}).expect(400);
      await send({ lines: [] }).expect(400);
      await send({ lines: [line], amountDue: 100 }).expect(400);
      await send({ lines: [{ ...line, quantity: 0 }] }).expect(400);
      await send({ lines: [{ ...line, quantity: 1.5 }] }).expect(400);
      await send({ lines: [{ ...line, unitAmount: -5 }] }).expect(400);
      await send({ lines: [{ ...line, description: ' ' }] }).expect(400);
      await send({ lines: [{ ...line, vatRate: 2000 }] }).expect(400);
      await send({
        lines: [{ ...line, quantity: 1_000_000, unitAmount: 2_000_000 }],
      }).expect(400);

      await chooseVat(workspace);
      await send({ amountDue: 100 }).expect(400);
      // The numbers follow the dates.
      const past = new Date(Date.now() - 3 * DAY_MS).toISOString();
      const future = new Date(Date.now() + 3 * DAY_MS).toISOString();
      await send({ lines: [line], issuedAt: past }).expect(409);
      await send({ lines: [line], issuedAt: future }).expect(400);
      await send({ lines: [line] }).expect(201);
      expect(await workspace.invoices(subscription.id)).toHaveLength(2);
    });
  });

  describe('frozen documents', () => {
    it('keeps the seller, the buyer and the file of the day of the issue', async () => {
      await chooseVat(workspace);
      const invoice = await bill();
      const { customerId } = await prisma.invoice.findUniqueOrThrow({
        where: { id: invoice.id },
      });
      const file = await pdf(`/invoices/${invoice.id}/pdf`);
      expect(file.subarray(0, 5).toString()).toBe('%PDF-');

      await chooseVat(workspace, { companyName: 'Renamed', vatRate: 1000 });
      await workspace.admin
        .patch(`/customers/${customerId}`, { name: 'Moved', ...BUYER })
        .expect(200);
      await workspace.pay(invoice).expect(201);

      const after = await read(invoice.id);
      expect(after.snapshot).toEqual(invoice.snapshot);
      expect(after.snapshot.seller.name).toBe(SELLER.companyName);
      expect(after.lines).toEqual(invoice.lines);
      expect(after.amountDue).toBe(1200);
      expect(await pdf(`/invoices/${invoice.id}/pdf`)).toEqual(file);
    });

    it('covers whole days, and never the same day twice', async () => {
      const { currentPeriodEnd, currentPeriodStart } =
        await workspace.subscribe(await workspace.plan());

      expect(currentPeriodStart).toMatch(/T00:00:00\.000Z$/);
      expect(currentPeriodEnd).toMatch(/T00:00:00\.000Z$/);
    });

    it('prints the last day of an older period that ends within a day', () => {
      const text = periodText(
        {
          periodStart: new Date('2026-10-05T12:30:00Z'),
          periodEnd: new Date('2026-11-05T12:30:00Z'),
        },
        'fr',
      );

      expect(text).toBe('du 05/10/2026 au 04/11/2026');
    });

    it('keeps the bank account and the code of the country of the day', async () => {
      const iban = 'FR76 3000 6000 0112 3456 7890 189';
      await chooseVat(workspace, { country: 'France', iban, bic: 'agrifrpp' });
      const invoice = await bill();

      expect(invoice.snapshot).toMatchObject({
        seller: { country: 'FR' },
        bankAccount: { iban: iban.replaceAll(' ', ''), bic: 'AGRIFRPP' },
      });
      await workspace.admin
        .put('/tenant-settings', { ...SELLER, iban: 'FR7612345' })
        .expect(400);
      await workspace.admin
        .put('/tenant-settings', { ...SELLER, country: 'Atlantis' })
        .expect(400);
    });

    it('stores one file when it is downloaded several times at once', async () => {
      const invoice = await bill();
      const files = await Promise.all(
        Array.from({ length: 5 }, () => pdf(`/invoices/${invoice.id}/pdf`)),
      );
      expect(new Set(files.map((file) => file.toString('base64'))).size).toBe(
        1,
      );
    });

    it('is protected by the database itself', async () => {
      await chooseVat(workspace);
      const invoice = await bill();
      await credit(invoice.id).expect(201);
      await pdf(`/invoices/${invoice.id}/pdf`);
      const where = { invoiceId: invoice.id };

      for (const change of [
        prisma.invoice.update({
          where: { id: invoice.id },
          data: { amountDue: 1, amountExclTax: 1, amountTax: 0 },
        }),
        prisma.invoice.update({
          where: { id: invoice.id },
          data: { invoiceNumber: 'OTHER' },
        }),
        prisma.invoiceLine.updateMany({ where, data: { description: 'x' } }),
        prisma.creditNote.updateMany({ where, data: { reason: 'x' } }),
        prisma.storedDocument.updateMany({ where, data: { filename: 'x' } }),
      ]) {
        await expect(change).rejects.toThrow('cannot change');
      }
    });

    it('prints a credit note, but not one of another invoice', async () => {
      const [invoice, other] = [await bill(), await bill()];
      const { id } = (await credit(invoice.id).expect(201)).body as Created;
      const url = `/credit-notes/${id}/pdf`;
      const file = await pdf(`/invoices/${invoice.id}${url}`);
      expect(await pdf(`/invoices/${invoice.id}${url}`)).toEqual(file);
      await workspace.admin.get(`/invoices/${other.id}${url}`).expect(404);
    });
  });

  describe('partial payments', () => {
    it('adds the payments up, and pays the invoice with the last one', async () => {
      const { id } = await bill();
      await pay(id, 400).expect(400);
      await pay(id, 400, 600).expect(201);
      expect(await read(id)).toMatchObject({
        status: 'ISSUED',
        amountPaid: 400,
        paidAt: null,
      });
      const customer = await prisma.invoice.findUniqueOrThrow({
        where: { id },
      });
      const summary = await workspace.admin
        .get(`/customers/${customer.customerId}/summary`)
        .expect(200);
      expect((summary.body as { balances: unknown }).balances).toEqual([
        { currency: 'EUR', paid: 400, due: 600, overdue: 0, toRefund: 0 },
      ]);

      await pay(id, 600).expect(201);
      expect(await read(id)).toMatchObject({
        status: 'PAID',
        amountPaid: 1000,
      });
    });

    it('counts once the same payment sent twice at the same time', async () => {
      const { id } = await bill();
      const statuses = (
        await Promise.all([1, 2, 3, 4].map(() => pay(id, 400, 600)))
      ).map(({ status }) => status);
      expect(statuses.sort()).toEqual([201, 409, 409, 409]);
      expect(await read(id)).toMatchObject({ amountPaid: 400 });
    });

    it('records what is left when it is marked as paid', async () => {
      const { id } = await bill();
      await pay(id, 400, 600).expect(201);
      await workspace.admin.patch(`/invoices/${id}/void`).expect(409);
      await workspace.admin.patch(`/invoices/${id}/paid`).expect(200);
      expect(await read(id)).toMatchObject({
        status: 'PAID',
        amountPaid: 1000,
        payments: [{ amount: 400 }, { amount: 600 }],
      });
    });

    it('makes the invoice due again when a payment is canceled', async () => {
      const { id } = await bill();
      const payment = (await pay(id, 1000).expect(201)).body as Created;
      const cancel = () =>
        workspace.admin.patch(`/payments/${payment.id}/cancel`, {
          reason: 'Rejected by the bank',
        });

      const statuses = (await Promise.all([cancel(), cancel()])).map(
        ({ status }) => status,
      );
      expect(statuses.sort()).toEqual([200, 409]);
      expect(await read(id)).toMatchObject({
        status: 'ISSUED',
        amountPaid: 0,
        paidAt: null,
      });

      // Late by now: it becomes overdue instead.
      await pay(id, 900, 100).expect(201);
      const last = (await pay(id, 100).expect(201)).body as Created;
      await prisma.invoice.update({
        where: { id },
        data: { dueAt: new Date(Date.now() - DAY_MS) },
      });
      await workspace.admin
        .patch(`/payments/${last.id}/cancel`, { reason: 'Typing error' })
        .expect(200);
      expect(await read(id)).toMatchObject({
        status: 'OVERDUE',
        amountPaid: 900,
      });
      const totals = await workspace.admin
        .get('/analytics/summary')
        .expect(200);
      expect(totals.body).toMatchObject({
        totalRevenuePaid: 900,
        revenueThisMonth: 900,
        overdueAmount: 100,
      });
    });
  });

  describe('credit notes and refunds', () => {
    it('voids an invoice with a credit note of its whole amount', async () => {
      await chooseVat(workspace);
      const invoice = await bill();
      await workspace.admin.patch(`/invoices/${invoice.id}/void`).expect(200);
      const voided = await read(invoice.id);
      expect(voided).toMatchObject({
        status: 'VOID',
        amountDue: 1200,
        amountCredited: 1200,
        creditNotes: [{ amount: 1200, amountTax: 200 }],
      });
      expect(voided.voidedAt).not.toBeNull();
      await pay(invoice.id, 1200, -1200).expect(400);
      await credit(invoice.id).expect(409);
    });

    it('credits a part of a line with its VAT, then the exact rest', async () => {
      await chooseVat(workspace);
      const invoice = await billLines([
        { description: 'Conseil', quantity: 1, unitAmount: 999 },
        { description: 'Livre', quantity: 1, unitAmount: 501, vatRate: 550 },
      ]);
      const total = invoice.amountDue;
      const lines = [{ invoiceLineId: invoice.lines[0].id, amount: 333 }];
      const preview = (
        await workspace.admin
          .post(`/invoices/${invoice.id}/credit-notes/preview`, { lines })
          .expect(200)
      ).body as { amount: number; amountTax: number; remainingAfter: number };
      expect(preview).toMatchObject({
        amount: 400,
        amountTax: 67,
        remainingAfter: total - 400,
      });
      const { remainingAfter } = preview;

      await credit(invoice.id, { lines }).expect(400);
      const statuses = (
        await Promise.all(
          [1, 2].map(() => credit(invoice.id, { lines, remainingAfter })),
        )
      ).map(({ status }) => status);
      expect(statuses.sort()).toEqual([201, 409]);

      const beyond = [{ invoiceLineId: invoice.lines[0].id, amount: 667 }];
      await credit(invoice.id, { lines: beyond, remainingAfter: 0 }).expect(
        409,
      );
      await credit(invoice.id, {
        lines: [...lines, ...lines],
        remainingAfter: 0,
      }).expect(400);
      await credit(invoice.id, {
        lines: [{ invoiceLineId: 999_999_999, amount: 1 }],
        remainingAfter: 0,
      }).expect(400);

      await credit(invoice.id).expect(201);
      const credited = await read(invoice.id);
      expect(credited).toMatchObject({ status: 'VOID', amountCredited: total });
      const notes = await prisma.creditNote.findMany({
        where: { invoiceId: invoice.id },
        orderBy: { id: 'asc' },
      });
      expect(notes.reduce((sum, note) => sum + note.amountTax!, 0)).toBe(
        invoice.amountTax,
      );
      expect(
        notes.map(({ creditNoteNumber }) => creditNoteNumber.slice(-6)),
      ).toEqual(['000001', '000002']);
    });

    it('pays the invoice when a credit covers what is left', async () => {
      const invoice = await bill();
      await pay(invoice.id, 700, 300).expect(201);
      const lines = [{ invoiceLineId: invoice.lines[0].id, amount: 300 }];
      await credit(invoice.id, { lines, remainingAfter: 0 }).expect(201);
      expect(await read(invoice.id)).toMatchObject({
        status: 'PAID',
        amountPaid: 700,
        amountCredited: 300,
      });
    });

    it('refunds a credited invoice, once, and never without a credit', async () => {
      const invoice = await bill();
      const { id } = invoice;
      const payment = (await pay(id, 1000).expect(201)).body as Created;
      await refund(id, 500, { remainingAfter: 0 }).expect(409);
      await credit(id).expect(201);
      expect(await read(id)).toMatchObject({ status: 'PAID' });

      const actions = await workspace.admin
        .get('/revenue-actions?type=REFUND_DUE')
        .expect(200);
      expect((actions.body as { data: unknown }).data).toMatchObject([
        { entityId: id, amount: 1000 },
      ]);

      const more = { remainingAfter: -600, paymentId: payment.id };
      const statuses = (
        await Promise.all([1, 2, 3].map(() => refund(id, 400, more)))
      ).map(({ status }) => status);
      expect(statuses.sort()).toEqual([201, 409, 409]);
      await refund(id, 601, { remainingAfter: 1 }).expect(400);
      await refund(id, 600, { paymentId: 999_999_999 }).expect(400);

      // A payment already given back in part cannot be canceled.
      await workspace.admin
        .patch(`/payments/${payment.id}/cancel`, { reason: 'Mistake' })
        .expect(409);
      const last = (await refund(id, 600).expect(201)).body as Created;
      expect(await read(id)).toMatchObject({ status: 'VOID', amountPaid: 0 });

      await workspace.admin
        .patch(`/invoices/${id}/refunds/${last.id}/cancel`, { reason: 'Error' })
        .expect(200);
      await workspace.admin
        .patch(`/invoices/${id}/refunds/${last.id}/cancel`, { reason: 'Error' })
        .expect(409);
      expect(await read(id)).toMatchObject({
        status: 'PAID',
        amountPaid: 600,
        voidedAt: null,
      });
      const totals = await workspace.admin
        .get('/analytics/summary')
        .expect(200);
      expect(totals.body).toMatchObject({
        totalRevenuePaid: 600,
        revenueThisMonth: 600,
        totalAmountDue: 0,
      });
    });

    it('keeps an overpayment to give back', async () => {
      const { id } = await bill();
      await pay(id, 1500).expect(400);
      await pay(id, 1500, -500).expect(201);
      await refund(id, 501).expect(409);
      await refund(id, 500).expect(201);
      expect(await read(id)).toMatchObject({
        status: 'PAID',
        amountPaid: 1000,
      });
    });

    it('lets a corrected invoice replace a canceled one', async () => {
      const subscription = await workspace.subscribe(await workspace.plan());
      const [wrong] = await workspace.invoices(subscription.id);
      const correct = () =>
        workspace.admin.post('/invoices', {
          subscriptionId: subscription.id,
          customerId: subscription.customerId,
          amountDue: 800,
          periodStart: wrong.periodStart,
          periodEnd: wrong.periodEnd,
          dueAt: wrong.dueAt,
        });

      await correct().expect(409);
      await credit(wrong.id).expect(201);
      const statuses = (await Promise.all([correct(), correct()])).map(
        ({ status }) => status,
      );
      expect(statuses.sort()).toEqual([201, 409]);
      // Nor do the jobs bill it again.
      await workspace.runJob('generate-due-invoices');
      expect(await workspace.invoices(subscription.id)).toHaveLength(2);
    });

    it('never loses a cent when everything happens at once', async () => {
      const invoice = await bill();
      const { id } = invoice;
      const lines = [{ invoiceLineId: invoice.lines[0].id, amount: 100 }];
      await Promise.all([
        pay(id, 1000),
        pay(id, 300, 700),
        credit(id),
        credit(id, { lines, remainingAfter: 900 }),
        workspace.admin.patch(`/invoices/${id}/paid`),
        workspace.admin.patch(`/invoices/${id}/void`),
      ]);
      const after = await read(id);
      const sum = (rows: { amount: number }[]) =>
        rows.reduce((total, { amount }) => total + amount, 0);
      expect(after.amountPaid).toBe(sum(after.payments));
      expect(after.amountCredited).toBe(sum(after.creditNotes));
      const remaining =
        after.amountDue - after.amountPaid - after.amountCredited;
      expect(remaining > 0).toBe(after.status === 'ISSUED');
    });

    it('numbers the credit notes without a gap', async () => {
      const invoices = [await bill(), await bill(), await bill()];
      await Promise.all(invoices.map(({ id }) => credit(id).expect(201)));
      await credit(invoices[0].id).expect(409);
      const next = await bill();
      await credit(next.id).expect(201);
      const notes = await prisma.creditNote.findMany({
        where: { tenant: { users: { some: { email: workspace.email } } } },
        orderBy: { id: 'asc' },
      });
      expect(
        notes.map((note) => Number(note.creditNoteNumber.slice(-6))),
      ).toEqual([1, 2, 3, 4]);
    });

    it('credits an invoice older than the lines by its amount', async () => {
      const { id } = await bill();
      const { tenantId, ...source } = await prisma.invoice.findUniqueOrThrow({
        where: { id },
      });
      const old = await prisma.invoice.create({
        data: {
          tenantId,
          customerId: source.customerId,
          subscriptionId: source.subscriptionId,
          invoiceNumber: 'OLD-1',
          currency: 'EUR',
          amountDue: 1000,
          periodStart: new Date('2020-01-01'),
          periodEnd: new Date('2020-02-01'),
          issuedAt: new Date('2020-01-01'),
          dueAt: new Date('2020-01-31'),
        },
      });
      await credit(old.id, { amount: 1001, remainingAfter: -1 }).expect(409);
      await credit(old.id, { amount: 400, remainingAfter: 600 }).expect(201);
      await credit(old.id).expect(201);
      const after = await read(old.id);
      expect(after).toMatchObject({ status: 'VOID', amountCredited: 1000 });
      await pdf(`/invoices/${old.id}/pdf`);
      await pdf(
        `/invoices/${old.id}/credit-notes/${after.creditNotes[0].id}/pdf`,
      );
    });
  });
});
