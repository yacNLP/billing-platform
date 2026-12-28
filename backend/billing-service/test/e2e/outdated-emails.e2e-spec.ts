import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { EmailOutboxService } from '../../src/email/email-outbox.service';
import { EmailService } from '../../src/email/email.service';
import type {
  SendEmailInput,
  SendEmailResult,
} from '../../src/email/email.types';
import { InvoiceEmailService } from '../../src/invoices/invoice-email.service';
import { TenantWork } from '../../src/common/tenant/tenant-work';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestInvoice, TestWorkspace } from '../utils/e2e-billing';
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
  reminderDays: [7],
  isAutoSendEnabled: true,
};

/** An email can wait for hours, and what it says can stop being true. */
describe('Emails that became outdated e2e', () => {
  const mode = process.env.EMAIL_MODE;
  let app: INestApplication;
  let prisma: PrismaService;
  let outbox: EmailOutboxService;
  let sendEmail: jest.SpyInstance<Promise<SendEmailResult>, [SendEmailInput]>;
  let workspace: TestWorkspace;
  let tenantId: number;
  let invoice: TestInvoice;

  beforeAll(async () => {
    process.env.EMAIL_MODE = 'file';
    ({ app } = await createE2eApp());
    await app.listen(0);
    prisma = app.get(PrismaService);
    outbox = app.get(EmailOutboxService);
    sendEmail = jest.spyOn(app.get(EmailService), 'sendEmail');
  });

  afterAll(async () => {
    await app.close();
    process.env.EMAIL_MODE = mode;
  });

  beforeEach(async () => {
    sendEmail
      .mockReset()
      .mockResolvedValue({ messageId: 'id', provider: 'resend', sent: true });
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
    await verifyWithoutEmail(prisma, workspace.email);
    await workspace.admin.put('/tenant-settings', SETTINGS).expect(200);
    const subscription = await workspace.subscribe(await workspace.plan());
    ({ tenantId } = subscription);
    [invoice] = await workspace.invoices(subscription.id);
    await prisma.tenantSettings.update({
      where: { tenantId },
      data: { remindersSince: new Date(Date.now() - 365 * DAY_MS) },
    });
    await prisma.invoice.update({
      where: { id: invoice.id },
      data: { dueAt: new Date(Date.now() - 8 * DAY_MS) },
    });
  });

  /** The provider is down: the reminder waits for its next attempt. */
  const waitingReminder = async (): Promise<number> => {
    sendEmail.mockRejectedValueOnce(new Error('Provider is down'));
    await workspace.runJob('send-reminders');
    let id = 0;
    await waitFor(async () => {
      const email = await prisma.emailMessage.findFirstOrThrow({
        where: { invoiceId: invoice.id, kind: 'invoice_reminder' },
      });
      expect(email.lastError).toBe('Provider is down');
      ({ id } = email);
    });
    sendEmail.mockClear();

    return id;
  };
  /** Not the emails of the account of the owner. */
  const sent = () =>
    sendEmail.mock.calls
      .map(([email]) => email)
      .filter(({ to }) => to.startsWith('customer_'));
  const queue = async (
    options: Parameters<InvoiceEmailService['queue']>[1],
  ): Promise<number> => {
    const emails = await app
      .get(TenantWork)
      .resolve(InvoiceEmailService, tenantId);

    return emails.queue(
      await prisma.invoice.findUniqueOrThrow({
        where: { id: invoice.id },
        include: { customer: true },
      }),
      options,
    );
  };
  const retry = async (id: number) => {
    await prisma.emailMessage.update({
      where: { id },
      data: { nextAttemptAt: new Date(0) },
    });
    await outbox.deliver(id);

    return prisma.emailMessage.findUniqueOrThrow({ where: { id } });
  };
  const pay = (amount: number) =>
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
  const onlinePayment = (status: 'PROCESSING' | 'OPEN') =>
    prisma.onlinePayment.create({
      data: {
        tenantId,
        invoiceId: invoice.id,
        origin: 'PAGE',
        status,
        amount: invoice.amountDue,
        currency: 'EUR',
        stripeAccountId: 'acct_test',
      },
    });

  const CHANGES: [string, string, () => Promise<unknown>][] = [
    [
      'the invoice is paid',
      'Nothing remains to pay on this invoice',
      () => pay(invoice.amountDue),
    ],
    [
      'the invoice is voided',
      'This invoice was canceled',
      () => workspace.admin.patch(`/invoices/${invoice.id}/void`).expect(200),
    ],
    [
      'a credit note settles what remained',
      'Nothing remains to pay on this invoice',
      async () => {
        await pay(400);
        await workspace.admin
          .post(`/invoices/${invoice.id}/credit-notes`, {
            reason: 'Commercial gesture',
            lines: [
              {
                invoiceLineId: (
                  await prisma.invoiceLine.findFirstOrThrow({
                    where: { invoiceId: invoice.id },
                  })
                ).id,
                amount: 600,
              },
            ],
            remainingAfter: 0,
          })
          .expect(201);
      },
    ],
    [
      'the reminders are turned off',
      'The reminders were turned off',
      () =>
        workspace.admin
          .put('/tenant-settings', { ...SETTINGS, reminderDays: [] })
          .expect(200),
    ],
    [
      'the customer refuses the reminders',
      'The reminders were turned off',
      () =>
        workspace.admin
          .patch(`/customers/${invoice.customerId}`, {
            areRemindersEnabled: false,
          })
          .expect(200),
    ],
    [
      'a payment is on its way',
      'A payment of this invoice is in progress',
      () => onlinePayment('PROCESSING'),
    ],
    [
      'the company is closed',
      'This company is closed',
      () =>
        prisma.tenant.update({
          where: { id: tenantId },
          data: { closedAt: new Date() },
        }),
    ],
    [
      'its period is contested',
      'This invoice waits for a decision',
      async () => {
        const { subscriptionId } = await prisma.invoice.findUniqueOrThrow({
          where: { id: invoice.id },
        });
        await prisma.subscriptionSuspension.create({
          data: {
            tenantId,
            subscriptionId: subscriptionId as number,
            suspendedAt: new Date(),
            regularizations: { create: { tenantId, invoiceId: invoice.id } },
          },
        });
      },
    ],
  ];

  it.each(CHANGES)(
    'does not send a waiting reminder once %s',
    async (_, reason, change) => {
      const id = await waitingReminder();
      await change();
      const email = await retry(id);

      expect(sent()).toEqual([]);
      // It stays in the history of the invoice, with the reason.
      expect(email).toMatchObject({
        status: 'SKIPPED',
        lastError: reason,
        content: null,
        sentAt: null,
      });
      expect(
        await prisma.auditLog.count({
          where: { tenantId, action: 'invoice.email_sent' },
        }),
      ).toBe(0);
    },
  );

  it('checks before the first attempt too', async () => {
    const id = await queue({ reminderDay: 7 });
    await pay(invoice.amountDue);

    expect((await retry(id)).status).toBe('SKIPPED');
    expect(sent()).toEqual([]);
  });

  it('sends a reminder that is still true, unchanged', async () => {
    sendEmail.mockRejectedValueOnce(new Error('Provider is down'));
    const id = await queue({ reminderDay: 7 });
    // An open page is not a payment.
    await onlinePayment('OPEN');
    await retry(id);
    expect((await retry(id)).status).toBe('SENT');
    const [first, second] = sent();

    expect(second).toEqual(first);
  });

  it('says what remains now, after a partial payment', async () => {
    const id = await waitingReminder();
    await pay(400);
    sendEmail.mockRejectedValueOnce(new Error('Provider is down'));
    await retry(id);
    expect((await retry(id)).status).toBe('SENT');
    const [first, second] = sent();
    const texts = [first.text, first.html].map((text) =>
      text?.replace(/\s|&nbsp;/g, ' '),
    );

    for (const text of texts) {
      expect(text).toContain('6,00 €');
      expect(text).not.toContain('10,00 €');
    }
    expect(first.attachments).toHaveLength(1);
    // The provider refuses a known key with another content.
    const { createdAt } = await prisma.emailMessage.findUniqueOrThrow({
      where: { id },
    });
    expect(first.idempotencyKey).not.toBe(`email-${createdAt.getTime()}-${id}`);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
  });

  it('does not tell of a failed payment once the invoice is paid', async () => {
    const id = await queue({ isPaymentFailure: true });
    // Not a reminder: the settings do not matter.
    await workspace.admin
      .put('/tenant-settings', { ...SETTINGS, reminderDays: [] })
      .expect(200);
    const other = await queue({ isPaymentFailure: true });
    expect((await retry(other)).status).toBe('SENT');
    await pay(invoice.amountDue);

    expect((await retry(id)).status).toBe('SKIPPED');
  });

  it('still sends the invoice itself once it is paid, but not once void', async () => {
    const id = await queue({});
    const later = await queue({});
    await pay(invoice.amountDue);
    expect((await retry(id)).status).toBe('SENT');

    const { payments } = (
      await workspace.admin.get(`/invoices/${invoice.id}`).expect(200)
    ).body as { payments: { id: number }[] };
    await workspace.admin
      .patch(`/payments/${payments[0].id}/cancel`, { reason: 'Mistake' })
      .expect(200);
    await workspace.admin
      .post(`/invoices/${invoice.id}/credit-notes`, { reason: 'Mistake' })
      .expect(201);
    expect(await retry(later)).toMatchObject({
      status: 'SKIPPED',
      lastError: 'This invoice was canceled',
    });
    // Asked afterwards, by somebody who knows.
    await workspace.admin
      .post(`/invoices/${invoice.id}/send-email`)
      .expect(201);
    expect(sent()).toHaveLength(2);
  });

  it('does not send the new invoices once this is turned off', async () => {
    const id = await queue({});
    await workspace.admin
      .put('/tenant-settings', { ...SETTINGS, isAutoSendEnabled: false })
      .expect(200);

    expect(await retry(id)).toMatchObject({
      status: 'SKIPPED',
      lastError: 'The sending of the new invoices was turned off',
    });
  });

  it('writes to the members of a closed company about their account only', async () => {
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { closedAt: new Date() },
    });
    const content = {
      recipient: 'a@example.com',
      subject: '',
      text: '',
      html: '',
    };
    const invitation = await outbox.queue(prisma, {
      ...content,
      tenantId,
      kind: 'invitation',
    });
    const notice = await outbox.queue(prisma, {
      ...content,
      tenantId,
      kind: 'security_notice',
    });

    expect((await retry(invitation)).status).toBe('SKIPPED');
    expect((await retry(notice)).status).toBe('SENT');
  });
});
