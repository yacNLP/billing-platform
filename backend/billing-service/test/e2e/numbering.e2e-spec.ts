import { INestApplication } from '@nestjs/common';
import { NumberedDocument } from '@prisma/client';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { issueInvoice } from '../../src/invoices/issue-invoice';
import type {
  Numbering,
  NumberingPreview,
} from '../../src/numbering/numbering.service';
import { takeNumber } from '../../src/numbering/take-number';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestWorkspace } from '../utils/e2e-billing';
import { E2EClient } from '../utils/e2e-client';

const YEAR = new Date().getUTCFullYear();
const FA = {
  kind: 'INVOICE',
  prefix: 'FA-',
  hasYear: true,
  digits: 4,
  startNumber: 1,
};
const AV = { ...FA, kind: 'CREDIT_NOTE', prefix: 'AV-' };

describe('Numbering e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;
  let tenantId: number;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    // Concurrent requests need one shared listening server.
    await app.listen(0);
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
    tenantId = (
      await prisma.user.findUniqueOrThrow({ where: { email: workspace.email } })
    ).tenantId;
  });

  afterAll(() => app.close());

  const read = async () =>
    (await workspace.admin.get('/numbering').expect(200)).body as Numbering;

  const preview = async (choice: object, status = 200) =>
    (await workspace.admin.post('/numbering/preview', choice).expect(status))
      .body as NumberingPreview;

  async function choose(choice: object, reason?: string): Promise<Numbering> {
    const { confirmation } = await preview(choice);
    return (
      await workspace.admin
        .put('/numbering', { ...choice, confirmation, reason })
        .expect(200)
    ).body as Numbering;
  }

  /** The number of the first invoice of a new subscription. */
  async function bill() {
    const { id } = await workspace.subscribe(await workspace.plan());
    return (await workspace.invoices(id))[0];
  }

  async function credit(invoiceId: number): Promise<string> {
    const res = await workspace.admin
      .post(`/invoices/${invoiceId}/credit-notes`, { reason: 'Error' })
      .expect(201);
    return (res.body as { creditNoteNumber: string }).creditNoteNumber;
  }

  it('keeps the default numbers of a company that chooses nothing', async () => {
    const invoice = await bill();
    expect(invoice.invoiceNumber).toBe(`INV-${tenantId}-000001`);
    expect(await credit(invoice.id)).toBe(`CN-${tenantId}-000001`);
    expect(await read()).toMatchObject({
      invoices: {
        isDefault: true,
        isUsed: true,
        lastNumber: `INV-${tenantId}-000001`,
        nextNumber: `INV-${tenantId}-000002`,
      },
      creditNotes: { isDefault: true, nextNumber: `CN-${tenantId}-000002` },
      history: [],
    });
  });

  it('follows the numbers of another software, for both documents', async () => {
    expect(await preview({ ...FA, startNumber: 148 })).toMatchObject({
      nextNumbers: [`FA-${YEAR}-0148`, `FA-${YEAR}-0149`, `FA-${YEAR}-0150`],
      nextYearNumber: `FA-${YEAR + 1}-0001`,
      lastNumber: null,
      needsReason: false,
    });
    await choose({ ...FA, startNumber: 148 });
    await choose({ ...AV, prefix: ' av/', hasYear: false, startNumber: 12 });
    const invoice = await bill();
    expect(invoice.invoiceNumber).toBe(`FA-${YEAR}-0148`);
    expect(await credit(invoice.id)).toBe('AV/0012');
    expect((await bill()).invoiceNumber).toBe(`FA-${YEAR}-0149`);

    // The file names have no slash.
    const { creditNotes } = (
      await workspace.admin.get(`/invoices/${invoice.id}`).expect(200)
    ).body as { creditNotes: { id: number }[] };
    const pdf = await workspace.admin
      .get(`/invoices/${invoice.id}/credit-notes/${creditNotes[0].id}/pdf`)
      .expect(200);
    expect(pdf.headers['content-disposition']).toContain('AV_0012.pdf');
    const { data } = (
      await workspace.admin.get(`/invoices?search=fa-${YEAR}-0148`).expect(200)
    ).body as { data: { id: number }[] };
    expect(data.map(({ id }) => id)).toEqual([invoice.id]);
  });

  it('gives each number once to simultaneous invoices, without a gap', async () => {
    await choose(FA);
    const planIds = await Promise.all(
      Array.from({ length: 8 }, () => workspace.plan()),
    );
    const refused = { planId: planIds[0], customerId: 999_999_999 };
    await Promise.all([
      ...planIds.map((planId) => workspace.subscribe(planId)),
      workspace.admin.post('/subscriptions', refused).expect(400),
    ]);
    // A transaction canceled after its number was given.
    await expect(
      prisma.$transaction(async (tx) => {
        await takeNumber(tx, tenantId, NumberedDocument.INVOICE, new Date());
        throw new Error('canceled');
      }),
    ).rejects.toThrow('canceled');
    await bill();

    const numbers = await prisma.invoice.findMany({
      where: { tenantId },
      orderBy: { id: 'asc' },
      select: { invoiceNumber: true },
    });
    expect(numbers.map(({ invoiceNumber }) => invoiceNumber).sort()).toEqual(
      Array.from({ length: 9 }, (_, n) => `FA-${YEAR}-000${n + 1}`),
    );
  });

  it('starts again at 1 each year, and never goes back', async () => {
    await choose({ ...FA, startNumber: 41 });
    const { id: subscriptionId, customerId } = await workspace.subscribe(
      await workspace.plan(),
    );
    const issue = (issuedAt: string, month: number) =>
      prisma.$transaction((tx) =>
        issueInvoice(tx, {
          tenantId,
          customerId,
          subscriptionId,
          currency: 'EUR',
          periodStart: new Date(Date.UTC(YEAR + 5, month)),
          periodEnd: new Date(Date.UTC(YEAR + 5, month + 1)),
          issuedAt: new Date(issuedAt),
          dueAt: new Date(issuedAt),
          lines: [{ description: 'Line', quantity: 1, unitAmount: 100 }],
        }),
      );

    expect((await issue(`${YEAR}-12-31T23:59:59.999Z`, 0)).invoiceNumber).toBe(
      `FA-${YEAR}-0042`,
    );
    expect(
      (await issue(`${YEAR + 1}-01-01T00:00:00.000Z`, 1)).invoiceNumber,
    ).toBe(`FA-${YEAR + 1}-0001`);
    await expect(issue(`${YEAR}-12-31T23:59:59.999Z`, 2)).rejects.toThrow(
      'cannot be older',
    );
    expect(
      (await issue(`${YEAR + 1}-01-01T10:00:00.000Z`, 3)).invoiceNumber,
    ).toBe(`FA-${YEAR + 1}-0002`);
  });

  it('refuses an invoice dated before the year of the numbering', async () => {
    await choose(FA);
    const { id, customerId, currentPeriodEnd } = await workspace.subscribe(
      await workspace.plan({ trialDays: 5 }),
    );
    await workspace.admin
      .post('/invoices', {
        subscriptionId: id,
        customerId,
        lines: [{ description: 'Old', quantity: 1, unitAmount: 100 }],
        periodStart: currentPeriodEnd,
        periodEnd: new Date(Date.parse(currentPeriodEnd) + 30 * DAY_MS),
        issuedAt: `${YEAR - 1}-12-31T00:00:00.000Z`,
        dueAt: new Date(Date.now() + 30 * DAY_MS),
      })
      .expect(409);
    expect((await read()).invoices.nextNumber).toBe(`FA-${YEAR}-0001`);
  });

  it('replaces a used numbering by a distinct one only, with a reason', async () => {
    const old = await bill();
    const before = await prisma.invoice.findUniqueOrThrow({
      where: { id: old.id },
    });
    const { confirmation, lastNumber, needsReason } = await preview(FA);
    expect({ lastNumber, needsReason }).toEqual({
      lastNumber: old.invoiceNumber,
      needsReason: true,
    });
    await workspace.admin
      .put('/numbering', { ...FA, confirmation })
      .expect(400);
    const numbering = await choose(FA, 'New commercial name');
    expect(numbering.history).toMatchObject([
      {
        firstNumber: `FA-${YEAR}-0001`,
        lastNumber: null,
        reason: 'New commercial name',
        isCurrent: true,
      },
      {
        firstNumber: `INV-${tenantId}-000001`,
        lastNumber: old.invoiceNumber,
        isCurrent: false,
      },
    ]);
    // Nothing used it yet: a mistake can be corrected.
    await choose({ ...FA, digits: 5, startNumber: 200 });
    expect((await bill()).invoiceNumber).toBe(`FA-${YEAR}-00200`);

    // Neither the same series lower, nor a third one in the same year.
    await preview({ ...FA, digits: 5, startNumber: 100 }, 409);
    await preview({ ...FA, prefix: 'FA/', hasYear: false }, 409);
    await preview({ ...FA, prefix: 'WEB-' }, 409);
    expect(
      await prisma.invoice.findUniqueOrThrow({ where: { id: old.id } }),
    ).toEqual(before);

    const logs = await prisma.auditLog.findMany({
      where: { tenantId, action: 'numbering.changed' },
      orderBy: { id: 'asc' },
    });
    expect(logs).toHaveLength(2);
    expect(logs[0].actorUserId).not.toBeNull();
    expect(logs[0].metadata).toMatchObject({
      kind: 'INVOICE',
      before: { prefix: `INV-${tenantId}-`, lastNumber: old.invoiceNumber },
      after: { prefix: 'FA-', nextNumber: `FA-${YEAR}-0001` },
      reason: 'New commercial name',
    });
  });

  it('refuses what both documents could share', async () => {
    await choose(FA);
    await preview({ ...AV, prefix: 'FA-' }, 409);
    await preview({ ...AV, prefix: 'FA/' }, 409);
    await preview({ ...AV, prefix: `INV-${tenantId}-` }, 409);
    await preview({ ...FA, prefix: `CN${tenantId}-` }, 409);
  });

  it.each([
    [{ prefix: 'FA' + '\u00e9' }],
    [{ prefix: 'DEMO-' }],
    [{ prefix: 'FA-2026-' }],
    [{ prefix: 'FA9' }],
    [{ digits: 2 }],
    [{ digits: 10 }],
    [{ startNumber: 0 }],
    [{ startNumber: 10_000 }],
    [{ kind: 'OTHER' }],
  ])('refuses %j', async (wrong) => {
    await preview({ ...FA, ...wrong }, 400);
  });

  it('only saves what was previewed', async () => {
    const { confirmation } = await preview(FA);
    await workspace.admin
      .put('/numbering', { ...FA, startNumber: 2, confirmation })
      .expect(409);
    // The first invoice came in the meantime: the choice is another one.
    await bill();
    await workspace.admin
      .put('/numbering', { ...FA, confirmation })
      .expect(409);
    expect((await read()).history).toEqual([]);
  });

  it('is for the admins, in their company only', async () => {
    const { email } = await workspace.addMember('BILLING');
    const member: E2EClient = await workspace.loginAs(email);
    await member.get('/numbering').expect(200);
    await member.post('/numbering/preview', FA).expect(403);
    await member.put('/numbering', FA).expect(403);

    const other = await TestWorkspace.create(app.getHttpServer() as Server);
    await choose(FA);
    expect((await bill()).invoiceNumber).toBe(`FA-${YEAR}-0001`);
    const theirs = (await other.admin.get('/numbering').expect(200))
      .body as Numbering;
    expect(theirs.invoices.isDefault).toBe(true);
    expect(theirs.history).toEqual([]);
    // The same prefix in another company is not a conflict.
    await other.admin.post('/numbering/preview', FA).expect(200);
  });

  it('lets PostgreSQL refuse a series that goes back', async () => {
    await choose({ ...FA, startNumber: 5 });
    await bill();
    const { id } = await prisma.numberingSeries.findFirstOrThrow({
      where: { tenantId },
    });

    for (const data of [{ lastNumber: 1 }, { prefix: 'X-' }, { digits: 6 }]) {
      await expect(
        prisma.numberingSeries.update({ where: { id }, data }),
      ).rejects.toThrow('only goes up');
    }
  });
});
