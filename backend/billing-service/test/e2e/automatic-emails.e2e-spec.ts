import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import {
  DAY_MS,
  TestInvoice,
  TestSubscription,
  TestWorkspace,
} from '../utils/e2e-billing';
import { Mailbox } from '../utils/e2e-mailbox';
import { verifyWithoutEmail } from '../utils/e2e-signup';
import { waitFor } from '../utils/e2e-wait';

jest.setTimeout(60_000);

const SETTINGS = {
  companyName: 'Studio Lumière',
  billingEmail: 'compta@lumiere.example',
  addressLine1: '1 rue de la Paix',
  city: 'Paris',
  postalCode: '75002',
  country: 'France',
  defaultCurrency: 'EUR',
  paymentTerms: 30,
};

describe('Automatic emails e2e', () => {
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
    process.env.EMAIL_MODE = mode;
  });

  beforeEach(async () => {
    process.env.EMAIL_MODE = 'file';
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
    await verifyWithoutEmail(prisma, workspace.email);
  });

  const configure = (settings: Record<string, unknown>) =>
    workspace.admin.put('/tenant-settings', { ...SETTINGS, ...settings });

  async function subscribe(): Promise<{
    subscription: TestSubscription;
    invoice: TestInvoice;
    email: string;
  }> {
    const subscription = await workspace.subscribe(await workspace.plan());
    const [invoice] = await workspace.invoices(subscription.id);
    const { email } = await prisma.customer.findUniqueOrThrow({
      where: { id: subscription.customerId },
    });
    return { subscription, invoice, email };
  }

  /** As if the due date had been this many days ago. */
  async function setDue(invoiceId: number, daysAgo: number): Promise<void> {
    await prisma.invoice.update({
      where: { id: invoiceId },
      data: { dueAt: new Date(Date.now() - daysAgo * DAY_MS - 60_000) },
    });
  }

  /** As if the company had chosen its reminders long ago. */
  async function ageReminders(): Promise<void> {
    await prisma.tenantSettings.updateMany({
      where: { tenant: { users: { some: { email: workspace.email } } } },
      data: { remindersSince: new Date(Date.now() - 365 * DAY_MS) },
    });
  }

  const remindersOf = (invoiceId: number) =>
    prisma.emailMessage.findMany({
      where: { invoiceId, kind: 'invoice_reminder' },
      orderBy: { id: 'asc' },
      select: { reminderDay: true, subject: true },
    });

  it('sends nothing until the company asks for it', async () => {
    const { invoice } = await subscribe();
    await setDue(invoice.id, 60);

    expect(await workspace.runJob('send-invoices')).toMatchObject({
      scanned: 0,
      updated: 0,
    });
    expect(await workspace.runJob('send-reminders')).toMatchObject({
      scanned: 0,
      updated: 0,
    });
    expect(
      await prisma.emailMessage.count({ where: { invoiceId: invoice.id } }),
    ).toBe(0);
  });

  it('sends each new invoice once, and not the older ones', async () => {
    const old = await subscribe();
    await configure({ isAutoSendEnabled: true }).expect(200);
    const recent = await subscribe();

    expect(await workspace.runJob('send-invoices')).toMatchObject({
      updated: 1,
    });
    await waitFor(() => expect(mailbox.to(recent.email)).toHaveLength(1));
    expect(mailbox.to(recent.email)[0]).toMatchObject({
      subject: `Facture ${recent.invoice.invoiceNumber}`,
      replyTo: SETTINGS.billingEmail,
    });
    expect(mailbox.to(recent.email)[0].attachments).toHaveLength(1);
    expect(mailbox.to(old.email)).toHaveLength(0);

    // Saving the settings again does not start over.
    await configure({ isAutoSendEnabled: true }).expect(200);
    expect(await workspace.runJob('send-invoices')).toMatchObject({
      scanned: 0,
    });
    expect(mailbox.to(recent.email)).toHaveLength(1);
  });

  it('does not send again an invoice sent by hand, nor a paid one', async () => {
    await configure({ isAutoSendEnabled: true }).expect(200);
    const byHand = await subscribe();
    const paid = await subscribe();
    await workspace.admin
      .post(`/invoices/${byHand.invoice.id}/send-email`)
      .expect(201);
    await workspace.pay(paid.invoice).expect(201);

    expect(await workspace.runJob('send-invoices')).toMatchObject({
      scanned: 0,
    });
  });

  it('sends each reminder once, with what remains to pay', async () => {
    await configure({ reminderDays: [15, -3, 7] }).expect(200);
    await ageReminders();
    const { invoice, email } = await subscribe();

    // Due in 30 days.
    expect(await workspace.runJob('send-reminders')).toMatchObject({
      scanned: 0,
    });

    await setDue(invoice.id, -3);
    await workspace.runJob('send-reminders');
    await workspace.runJob('send-reminders');
    expect(await remindersOf(invoice.id)).toMatchObject([{ reminderDay: -3 }]);

    await workspace.admin
      .post('/payments', {
        invoiceId: invoice.id,
        status: 'SUCCESS',
        amount: 400,
        remainingAfter: 600,
        currency: 'EUR',
        paidAt: new Date().toISOString(),
      })
      .expect(201);
    await setDue(invoice.id, 8);
    await workspace.runJob('mark-overdue-invoices');
    await Promise.all([
      workspace.runJob('send-reminders'),
      workspace.runJob('send-reminders'),
    ]);
    expect((await remindersOf(invoice.id)).map((r) => r.reminderDay)).toEqual([
      -3, 7,
    ]);
    await waitFor(() => expect(mailbox.to(email)).toHaveLength(2));
    const last = mailbox
      .to(email)
      .find(({ subject }) => subject.startsWith('Rappel'));
    expect(last?.text?.replace(/\s/g, ' ')).toContain('Il reste 6,00 €');
  });

  it('sends one reminder, not three, when several days have passed', async () => {
    await configure({ reminderDays: [0, 7, 15] }).expect(200);
    await ageReminders();
    const { invoice } = await subscribe();
    await setDue(invoice.id, 20);

    await workspace.runJob('send-reminders');
    await workspace.runJob('send-reminders');

    expect(await remindersOf(invoice.id)).toMatchObject([{ reminderDay: 15 }]);
  });

  it('does not chase old debts when the reminders are turned on', async () => {
    const { invoice } = await subscribe();
    await setDue(invoice.id, 20);
    await configure({ reminderDays: [7, 21] }).expect(200);

    await workspace.runJob('send-reminders');
    expect(await remindersOf(invoice.id)).toEqual([]);
  });

  it('spares the paid invoices, the refusing customers and the contested periods', async () => {
    await configure({ reminderDays: [7] }).expect(200);
    await ageReminders();
    const [paid, refusing, contested] = [
      await subscribe(),
      await subscribe(),
      await subscribe(),
    ];
    for (const { invoice } of [paid, refusing, contested]) {
      await setDue(invoice.id, 10);
    }
    await workspace.pay(paid.invoice).expect(201);
    await workspace.admin
      .patch(`/customers/${refusing.subscription.customerId}`, {
        areRemindersEnabled: false,
      })
      .expect(200);
    const { id: subscriptionId, tenantId } = contested.subscription;
    await prisma.subscriptionSuspension.create({
      data: {
        tenantId,
        subscriptionId,
        suspendedAt: new Date(),
        regularizations: {
          create: { tenantId, invoiceId: contested.invoice.id },
        },
      },
    });

    expect(await workspace.runJob('send-reminders')).toMatchObject({
      scanned: 0,
    });
  });

  it('needs an admin whose email is verified, and refuses invalid days', async () => {
    await configure({ reminderDays: [7, 7] }).expect(400);
    await configure({ reminderDays: [200] }).expect(400);
    await configure({ reminderDays: [1.5] }).expect(400);
    await configure({ reminderDays: null }).expect(400);

    await prisma.user.update({
      where: { email: workspace.email },
      data: { emailVerifiedAt: null },
    });
    await configure({ reminderDays: [7] }).expect(403);
    await configure({ isAutoSendEnabled: true }).expect(403);
    // The other settings stay free.
    await configure({ phone: '0102030405' }).expect(200);
  });

  it('marks nothing as sent while the emails are off', async () => {
    await configure({ isAutoSendEnabled: true, reminderDays: [7] }).expect(200);
    await ageReminders();
    const { invoice } = await subscribe();
    await setDue(invoice.id, 10);
    process.env.EMAIL_MODE = 'noop';

    await workspace.runJob('send-invoices');
    await workspace.runJob('send-reminders');

    expect(
      await prisma.emailMessage.count({ where: { invoiceId: invoice.id } }),
    ).toBe(0);
  });
});
