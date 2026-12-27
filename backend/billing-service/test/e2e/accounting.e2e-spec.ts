import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import type {
  AccountingExportView,
  AccountingPreview,
} from '../../src/accounting/accounting.service';
import { DEFAULT_ACCOUNTS } from '../../src/accounting/accounting-settings';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestWorkspace } from '../utils/e2e-billing';
import { chooseVat } from '../utils/e2e-legal';

const day = (offset = 0) =>
  new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);
const TODAY = { from: day(), to: day() };

describe('Accounting exports e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    await app.listen(0);
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
    await chooseVat(workspace);
  });

  afterAll(() => app.close());

  const preview = async (period = TODAY) =>
    (
      await workspace.admin
        .get(`/accounting/preview?from=${period.from}&to=${period.to}`)
        .expect(200)
    ).body as AccountingPreview;
  const createExport = async (period = TODAY, format = 'FEC') =>
    (
      await workspace.admin
        .post('/accounting/exports', { ...period, format })
        .expect(201)
    ).body as AccountingExportView;
  const download = async (id: number) =>
    workspace.admin
      .get(`/accounting/exports/${id}/file`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      })
      .expect(200);
  const rowsOf = async (id: number) => {
    const [header, ...rows] = String((await download(id)).body)
      .trimEnd()
      .split('\r\n')
      .map((line) => line.split('\t'));

    return rows.map((row) =>
      Object.fromEntries(row.map((value, index) => [header[index], value])),
    );
  };
  const cents = (value: string) =>
    Math.round(Number(value.replace(',', '.')) * 100);
  const balances = ({ accounts }: AccountingPreview) =>
    Object.fromEntries(
      accounts.map(({ account, credit, debit }) => [account, debit - credit]),
    );
  /** 10 € and 2 € of VAT. */
  const bill = async () => {
    const { id } = await workspace.subscribe(await workspace.plan());
    return (await workspace.invoices(id))[0];
  };
  const pay = async (invoiceId: number) =>
    (
      await workspace.admin
        .post('/payments', {
          invoiceId,
          amount: 1200,
          currency: 'EUR',
          status: 'SUCCESS',
          paidAt: new Date().toISOString(),
        })
        .expect(201)
    ).body as { id: number };

  it('exports balanced entries that follow the documents and the money', async () => {
    const paid = await bill();
    await pay(paid.id);
    const credited = await bill();
    await workspace.admin
      .post(`/invoices/${credited.id}/credit-notes`, { reason: 'Mistake' })
      .expect(201);
    await bill();

    const before = await preview();
    expect(before).toMatchObject({
      currency: 'EUR',
      entries: 5,
      otherCurrencies: 0,
      unknownFees: 0,
      paidWithoutPayment: 0,
      lastExport: null,
    });
    // One invoice still due, and the credited one that came back to nothing.
    expect(balances(before)).toEqual({
      '411000': 1200,
      '706000': -2000,
      '445710': -400,
      '512000': 1200,
    });

    const created = await createExport();
    expect(created).toMatchObject({
      startsOn: `${TODAY.from}T00:00:00.000Z`,
      entries: 5,
      total: before.total,
      filename: `ecritures-${TODAY.from}-${TODAY.to}.txt`,
      createdBy: { email: workspace.email },
    });
    const rows = await rowsOf(created.id);
    const entries = new Map<string, number>();

    for (const { Credit, Debit, EcritureNum } of rows) {
      entries.set(
        EcritureNum,
        (entries.get(EcritureNum) ?? 0) + cents(Debit) - cents(Credit),
      );
    }

    // Numbered without a gap, each one balanced.
    expect([...entries]).toEqual(
      ['1', '2', '3', '4', '5'].map((number) => [number, 0]),
    );
    expect(rows[0]).toMatchObject({
      JournalCode: 'VT',
      CompteNum: '411000',
      CompAuxLib: 'Customer',
      PieceRef: paid.invoiceNumber,
      Debit: '12,00',
    });

    // A new name does not change the entries already given.
    await workspace.admin
      .patch(`/customers/${paid.customerId}`, { name: 'Renamed' })
      .expect(200);
    expect((await preview()).lastExport).toMatchObject({
      id: created.id,
      isIdentical: true,
    });
    await bill();
    expect((await preview()).lastExport).toMatchObject({ isIdentical: false });
    // The file already given does not change.
    expect(await rowsOf(created.id)).toEqual(rows);
  });

  it('never changes a past day: a cancellation has its own', async () => {
    const invoice = await bill();
    const { id } = await pay(invoice.id);
    const yesterday = new Date(Date.now() - DAY_MS);
    await prisma.payment.update({
      where: { id },
      data: { paidAt: yesterday },
    });
    const past = { from: day(-1), to: day(-1) };
    const before = await createExport(past);

    await workspace.admin
      .patch(`/payments/${id}/cancel`, { reason: 'Wrong invoice' })
      .expect(200);

    expect((await preview(past)).lastExport).toMatchObject({
      id: before.id,
      isIdentical: true,
    });
    expect(balances(await preview(past))).toEqual({
      '411000': -1200,
      '512000': 1200,
    });
    expect(balances(await preview())).toMatchObject({ '512000': -1200 });
    expect(balances(await preview({ from: day(-1), to: day() }))).toEqual({
      '411000': 1200,
      '706000': -1000,
      '445710': -200,
      '512000': 0,
    });
  });

  it('separates the online payments and their fees', async () => {
    const invoice = await bill();
    const { id } = await pay(invoice.id);
    const { tenantId } = await prisma.payment.findUniqueOrThrow({
      where: { id },
    });
    const online = await prisma.onlinePayment.create({
      data: {
        tenantId,
        invoiceId: invoice.id,
        paymentId: id,
        origin: 'PAGE',
        status: 'SUCCEEDED',
        amount: 1200,
        currency: 'EUR',
        stripeAccountId: 'acct_test',
      },
    });
    expect(await preview()).toMatchObject({ unknownFees: 1 });

    await prisma.onlinePayment.update({
      where: { id: online.id },
      data: { feeAmount: 34 },
    });
    const known = await preview();
    expect(known.unknownFees).toBe(0);
    expect(balances(known)).toMatchObject({
      '411000': 0,
      '517000': 1166,
      '627000': 34,
    });
  });

  it('records a refund, and its cancellation', async () => {
    const invoice = await bill();
    await pay(invoice.id);
    await workspace.admin
      .post(`/invoices/${invoice.id}/credit-notes`, {
        reason: 'Returned',
        remainingAfter: -1200,
      })
      .expect(201);
    await workspace.admin
      .post(`/invoices/${invoice.id}/refunds`, {
        amount: 1200,
        refundedAt: new Date().toISOString(),
        reason: 'Returned',
        remainingAfter: 0,
      })
      .expect(201);
    expect(balances(await preview())).toEqual({
      '411000': 0,
      '706000': 0,
      '445710': 0,
      '512000': 0,
    });

    const { id } = await prisma.refund.findFirstOrThrow({
      where: { invoiceId: invoice.id },
    });
    await workspace.admin
      .patch(`/invoices/${invoice.id}/refunds/${id}/cancel`, {
        reason: 'Never sent',
      })
      .expect(200);
    expect(balances(await preview())).toMatchObject({
      '411000': -1200,
      '512000': 1200,
    });
  });

  it('says what it leaves out', async () => {
    // Older data: new plans use the currency of the workspace.
    const planId = await workspace.plan();
    await prisma.plan.update({
      where: { id: planId },
      data: { currency: 'USD' },
    });
    await workspace.subscribe(planId);
    const marked = await bill();
    await prisma.invoice.update({
      where: { id: marked.id },
      data: { status: 'PAID', paidAt: new Date(), amountPaid: 1200 },
    });

    expect(await preview()).toMatchObject({
      entries: 1,
      otherCurrencies: 1,
      paidWithoutPayment: 1,
    });
  });

  it('reverses what an older version voided without a credit note', async () => {
    const invoice = await bill();
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: { status: 'VOID', voidedAt: new Date() },
    });

    expect(await preview()).toMatchObject({ entries: 2 });
    expect(balances(await preview())).toEqual({
      '411000': 0,
      '706000': 0,
      '445710': 0,
    });
  });

  it('uses the accounts and the journals of the accountant', async () => {
    const current = await workspace.admin
      .get('/accounting/settings')
      .expect(200);
    expect(current.body).toEqual(DEFAULT_ACCOUNTS);
    const settings = {
      ...DEFAULT_ACCOUNTS,
      salesJournal: ' ven ',
      salesAccount: '70610000',
    };
    await workspace.admin.put('/accounting/settings', settings).expect(200);
    await bill();

    const [row, sale] = await rowsOf((await createExport()).id);
    expect(row.JournalCode).toBe('VEN');
    expect(sale.CompteNum).toBe('70610000');

    for (const wrong of ['', '70', '706-1', '=1+1', null]) {
      await workspace.admin
        .put('/accounting/settings', { ...settings, salesAccount: wrong })
        .expect(400);
    }

    const audit = await prisma.auditLog.findMany({
      where: { action: { startsWith: 'accounting.' } },
      orderBy: { id: 'desc' },
      take: 2,
    });
    expect(audit.map(({ action }) => action)).toEqual([
      'accounting.exported',
      'accounting.settings_updated',
    ]);
  });

  it('gives the same entries in a CSV file, checked by its fingerprint', async () => {
    await bill();
    const { id, sha256 } = await createExport(TODAY, 'CSV');
    const res = await download(id);
    const content = res.body as Buffer;

    expect(res.headers['content-disposition']).toContain('.csv');
    expect(createHash('sha256').update(content).digest('hex')).toBe(sha256);
    expect(content.toString()).toContain('JournalCode;JournalLib;EcritureNum');
    expect((await preview()).lastExport).toMatchObject({ isIdentical: true });
  });

  it('refuses an empty export and a period that means nothing', async () => {
    await workspace.admin
      .post('/accounting/exports', { ...TODAY, format: 'FEC' })
      .expect(400);

    for (const query of [
      '',
      'from=2027-02-30&to=2027-03-01',
      'from=2027-02-02&to=2027-02-01',
      'from=2025-01-01&to=2026-01-02',
      'from=2027-02&to=2027-03',
    ]) {
      await workspace.admin.get(`/accounting/preview?${query}`).expect(400);
    }

    await workspace.admin
      .get('/accounting/preview?from=2028-01-01&to=2028-12-31')
      .expect(200);
  });

  it('is for the admins of the company only', async () => {
    await bill();
    const { id } = await createExport();
    const member = await workspace.loginAs(
      (await workspace.addMember('USER')).email,
    );
    const stranger = await TestWorkspace.create(app.getHttpServer() as Server);

    for (const path of [
      'settings',
      `preview?from=${day()}&to=${day()}`,
      'exports',
      `exports/${id}/file`,
    ]) {
      await member.get(`/accounting/${path}`).expect(403);
    }

    await stranger.admin.get(`/accounting/exports/${id}/file`).expect(404);
    expect(
      (await stranger.admin.get('/accounting/exports').expect(200)).body,
    ).toEqual([]);
    const empty = await stranger.admin
      .get(`/accounting/preview?from=${day()}&to=${day()}`)
      .expect(200);
    expect(empty.body).toMatchObject({ entries: 0, accounts: [] });
  });
});
