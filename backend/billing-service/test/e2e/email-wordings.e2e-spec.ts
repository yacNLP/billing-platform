import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { EmailOutboxService } from '../../src/email/email-outbox.service';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestInvoice, TestWorkspace } from '../utils/e2e-billing';
import { Mailbox } from '../utils/e2e-mailbox';
import { verifyWithoutEmail } from '../utils/e2e-signup';
import { waitFor } from '../utils/e2e-wait';

jest.setTimeout(60_000);

type Wording = {
  kind: string;
  locale: string;
  subject: string | null;
  text: string;
  isCustom: boolean;
  default: { subject: string | null; text: string };
};

describe('Email wordings e2e', () => {
  const mode = process.env.EMAIL_MODE;
  let app: INestApplication;
  let prisma: PrismaService;
  let mailbox: Mailbox;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    process.env.EMAIL_MODE = 'file';
    ({ app } = await createE2eApp());
    await app.listen(0);
    prisma = app.get(PrismaService);
    mailbox = new Mailbox(app);
  });

  afterAll(async () => {
    await app.close();
    process.env.EMAIL_MODE = mode ?? 'noop';
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
    await verifyWithoutEmail(prisma, workspace.email);
  });

  const read = async (from = workspace) =>
    (await from.admin.get('/email-wordings').expect(200)).body as {
      variables: string[];
      wordings: Wording[];
    };
  const find = async (kind: string, locale = 'fr', from = workspace) =>
    (await read(from)).wordings.find(
      (wording) => wording.kind === kind && wording.locale === locale,
    )!;
  const save = (path: string, body: object) =>
    workspace.admin.put(`/email-wordings/${path}`, body);

  async function bill(): Promise<{
    invoice: TestInvoice;
    customerId: number;
    to: string;
  }> {
    const { id, customerId } = await workspace.subscribe(
      await workspace.plan(),
    );
    const [invoice] = await workspace.invoices(id);
    const { email } = await prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    return { invoice, customerId, to: email };
  }

  /** Reminders chosen long ago, and an invoice due in or since some days. */
  async function remind(day: number, invoiceId: number): Promise<void> {
    const { tenantId } = await prisma.invoice.update({
      where: { id: invoiceId },
      data: { dueAt: new Date(Date.now() - day * DAY_MS - 60_000) },
    });
    await prisma.tenantSettings.update({
      where: { tenantId },
      data: {
        reminderDays: [day],
        remindersSince: new Date(Date.now() - 365 * DAY_MS),
      },
    });
  }

  it('sends the text of the company, then the default one again', async () => {
    const { invoice, customerId, to } = await bill();
    await save('invoice/fr', {
      subject: 'Votre facture {{invoiceNumber}}',
      text: 'Bonjour {{customerName}},\n\nTotal : {{invoiceTotal}}.',
    }).expect(204);
    await save('signature/fr', { text: 'Léa\nComptabilité' }).expect(204);
    // The other language keeps its own text.
    await save('invoice/en', { subject: 'English', text: 'Hi' }).expect(204);
    await prisma.customer.update({
      where: { id: customerId },
      data: { name: '<b>Zoé</b>' },
    });

    await workspace.admin
      .post(`/invoices/${invoice.id}/send-email`)
      .expect(201);
    const [email] = mailbox.to(to);
    expect(email.subject).toBe(`Votre facture ${invoice.invoiceNumber}`);
    expect(email.text).toContain('Bonjour <b>Zoé</b>,\n\nTotal : 10,00');
    expect(email.text).toContain('Léa\nComptabilité');
    expect(email.html).toContain('&lt;b&gt;Zoé&lt;/b&gt;');
    expect(email.html).not.toContain('<b>');
    expect(email.attachments).toHaveLength(1);

    await workspace.admin.delete('/email-wordings/invoice/fr').expect(204);
    await workspace.admin.delete('/email-wordings/invoice/fr').expect(204);
    const wording = await find('invoice');
    expect(wording).toMatchObject({ isCustom: false, ...wording.default });
    expect(await find('invoice', 'en')).toMatchObject({ isCustom: true });
    await workspace.admin
      .post(`/invoices/${invoice.id}/send-email`)
      .expect(201);
    expect(mailbox.to(to)[1].subject).toBe(`Facture ${invoice.invoiceNumber}`);

    const logs = await prisma.auditLog.findMany({
      where: {
        tenantId: (
          await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })
        ).tenantId,
        action: { startsWith: 'email_wording.' },
      },
      orderBy: { id: 'asc' },
      select: { action: true, metadata: true },
    });
    expect(logs).toHaveLength(4);
    expect(logs[3]).toEqual({
      action: 'email_wording.reset',
      metadata: { kind: 'invoice', locale: 'fr' },
    });
  });

  it('refuses links, unknown variables, and what is not a text', async () => {
    const ok = { subject: 'Facture', text: 'Bonjour' };
    const refused: [string, object, string | RegExp][] = [
      ['invoice/fr', { ...ok, text: 'https://evil.example' }, /^Links are/],
      ['signature/fr', { text: 'www.evil.example' }, /^Links are/],
      [
        'invoice/fr',
        { ...ok, text: '{{password}}' },
        'Unknown variable: password',
      ],
      ['invoice/fr', { ...ok, subject: 'A\nBcc: x' }, /on one line$/],
      ['invoice/fr', { ...ok, subject: '  ' }, /^An email needs/],
      ['invoice/fr', { text: 'Bonjour' }, /^An email needs/],
      ['invoice/fr', { ...ok, text: 'x'.repeat(3001) }, /3000/],
      ['invoice/fr', { ...ok, subject: 'x'.repeat(151) }, /150/],
      ['signature/fr', { text: 'x'.repeat(501) }, /500/],
      ['invoice/fr', { ...ok, text: { set: 'x' } }, /text/],
      // Nobody chooses who the email comes from, nor where the replies go.
      ['invoice/fr', { ...ok, from: 'x@example.com' }, /from/],
      ['payment_failure/fr', ok, /kind/],
      ['invoice/de', ok, /locale/],
    ];

    for (const [path, body, reason] of refused) {
      for (const res of [
        await save(path, body).expect(400),
        await workspace.admin
          .post(`/email-wordings/${path}/preview`, body)
          .expect(400),
      ]) {
        const { message } = res.body as { message: string | string[] };
        expect([message].flat().join()).toEqual(
          typeof reason === 'string' ? reason : expect.stringMatching(reason),
        );
      }
    }

    expect((await read()).wordings.some(({ isCustom }) => isCustom)).toBe(
      false,
    );
  });

  it('shows the email before it is saved, without sending it', async () => {
    await save('signature/en', { text: 'Léa' }).expect(204);
    const emails = await prisma.emailMessage.count();
    const res = await workspace.admin
      .post('/email-wordings/reminder_after_due/en/preview', {
        subject: 'Late: {{invoiceNumber}}',
        text: 'Dear {{customerName}}, <i>pay</i> {{amountDue}}',
      })
      .expect(200);
    const preview = res.body as { subject: string; text: string; html: string };

    expect(preview.subject).toBe('Late: INV-0000');
    expect(preview.text).toContain('Dear Sample Customer');
    expect(preview.text).toContain('€1,200.00');
    expect(preview.text).toContain('Léa');
    expect(preview.html).toContain('&lt;i&gt;pay&lt;/i&gt;');
    expect(await prisma.emailMessage.count()).toBe(emails);
    expect(await find('reminder_after_due', 'en')).toMatchObject({
      isCustom: false,
    });
  });

  it('belongs to one company, and to its admins', async () => {
    await save('invoice/fr', { subject: 'À moi', text: 'Bonjour' }).expect(204);
    const other = await TestWorkspace.create(app.getHttpServer() as Server);
    expect(await find('invoice', 'fr', other)).toMatchObject({
      isCustom: false,
    });
    await other.admin.delete('/email-wordings/invoice/fr').expect(204);
    expect(await find('invoice')).toMatchObject({ subject: 'À moi' });

    for (const role of ['BILLING', 'USER'] as const) {
      const member = await workspace.loginAs(
        (await workspace.addMember(role)).email,
      );
      await member.get('/email-wordings').expect(403);
      await member.put('/email-wordings/invoice/fr', {}).expect(403);
      await member.delete('/email-wordings/invoice/fr').expect(403);
      await member.post('/email-wordings/invoice/fr/preview', {}).expect(403);
    }
  });

  it('writes before the due date, once, then after it', async () => {
    await save('reminder_before_due/fr', {
      subject: 'Bientôt {{invoiceNumber}}',
      text: 'Avant le {{dueDate}}',
    }).expect(204);
    await save('reminder_after_due/fr', {
      subject: 'En retard {{invoiceNumber}}',
      text: 'Depuis le {{dueDate}}',
    }).expect(204);
    const { invoice, to } = await bill();
    await remind(-3, invoice.id);

    expect(await workspace.runJob('send-reminders')).toMatchObject({
      updated: 1,
    });
    expect(await workspace.runJob('send-reminders')).toMatchObject({
      updated: 0,
    });
    await waitFor(() => expect(mailbox.to(to)).toHaveLength(1));
    expect(mailbox.to(to)[0].subject).toBe(`Bientôt ${invoice.invoiceNumber}`);

    await remind(7, invoice.id);
    await workspace.runJob('send-reminders');
    await waitFor(() => expect(mailbox.to(to)).toHaveLength(2));
    expect(mailbox.to(to)[1].subject).toBe(
      `En retard ${invoice.invoiceNumber}`,
    );
  });

  it('keeps the text of a waiting email, and still reads the invoice', async () => {
    const outbox = app.get(EmailOutboxService);
    const hold = jest
      .spyOn(outbox, 'deliverSoon')
      .mockImplementation(() => undefined);
    const waiting = async () => {
      const { invoice, to } = await bill();
      await remind(-3, invoice.id);
      await workspace.runJob('send-reminders');
      const { id } = await prisma.emailMessage.findFirstOrThrow({
        where: { invoiceId: invoice.id },
      });
      return { id, invoice, to };
    };
    const pay = (invoice: TestInvoice, amount: number) =>
      workspace.admin
        .post('/payments', {
          invoiceId: invoice.id,
          status: 'SUCCESS',
          amount,
          remainingAfter: invoice.amountDue - amount,
          currency: 'EUR',
          paidAt: new Date().toISOString(),
        })
        .expect(201);

    try {
      const unchanged = await waiting();
      const paid = await waiting();
      const partlyPaid = await waiting();
      await save('reminder_before_due/fr', {
        subject: 'Nouveau texte',
        text: 'Reste {{amountDue}}',
      }).expect(204);
      await pay(paid.invoice, paid.invoice.amountDue);
      await pay(partlyPaid.invoice, 400);

      expect(await outbox.deliver(unchanged.id)).toBe('SENT');
      expect(mailbox.to(unchanged.to)[0].subject).toMatch(/^Facture INV/);
      expect(await outbox.deliver(paid.id)).toBe('SKIPPED');
      expect(mailbox.to(paid.to)).toHaveLength(0);
      // Written again as a whole, because the amount is no longer right.
      expect(await outbox.deliver(partlyPaid.id)).toBe('SENT');
      expect(mailbox.to(partlyPaid.to)[0]).toMatchObject({
        subject: 'Nouveau texte',
      });
      expect(mailbox.to(partlyPaid.to)[0].text).toMatch(/Reste 6,00/);
    } finally {
      hold.mockRestore();
    }
  });

  it('keeps what was written to a customer, until they are erased', async () => {
    await save('invoice/fr', {
      subject: 'Pour {{customerName}}',
      text: 'Bonjour',
    }).expect(204);
    const { invoice, customerId, to } = await bill();
    await workspace.admin
      .post(`/invoices/${invoice.id}/send-email`)
      .expect(201);
    const history = async () =>
      (await workspace.admin.get(`/customers/${customerId}/emails`).expect(200))
        .body as Record<string, unknown>[];

    const [email] = await history();
    expect(email).toMatchObject({
      kind: 'invoice',
      recipient: to,
      subject: 'Pour Customer',
      status: 'SENT',
      invoice: { id: invoice.id, invoiceNumber: invoice.invoiceNumber },
    });
    expect(email).not.toHaveProperty('content');

    const other = await TestWorkspace.create(app.getHttpServer() as Server);
    await other.admin.get(`/customers/${customerId}/emails`).expect(404);
    const reader = await workspace.loginAs(
      (await workspace.addMember('USER')).email,
    );
    await reader.get(`/customers/${customerId}/emails`).expect(403);

    await prisma.subscription.updateMany({
      where: { customerId },
      data: { status: 'CANCELED' },
    });
    await workspace.admin.patch(`/invoices/${invoice.id}/void`).expect(200);
    await prisma.emailMessage.create({
      data: {
        tenantId: (
          await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })
        ).tenantId,
        customerId,
        kind: 'portal_access',
        recipient: to,
        subject: 'Accès',
        status: 'FAILED',
        lastError: `Invalid address ${to}`,
      },
    });
    await workspace.admin
      .post(`/customers/${customerId}/anonymize`, { email: to })
      .expect(200);
    const erased = JSON.stringify(await history());
    expect(erased).not.toContain(to);
    expect(erased).not.toContain('Pour Customer');
  });
});
