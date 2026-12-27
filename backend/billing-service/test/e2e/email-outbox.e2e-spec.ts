import { INestApplication } from '@nestjs/common';
import { Server } from 'http';

import { EmailOutboxService } from '../../src/email/email-outbox.service';
import {
  EmailRejectedError,
  EmailService,
} from '../../src/email/email.service';
import type {
  SendEmailInput,
  SendEmailResult,
} from '../../src/email/email.types';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { TestWorkspace } from '../utils/e2e-billing';
import { verifyWithoutEmail } from '../utils/e2e-signup';

const SENT: SendEmailResult = {
  messageId: 'provider-id',
  provider: 'resend',
  sent: true,
};

describe('Email outbox e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let outbox: EmailOutboxService;
  let sendEmail: jest.SpyInstance<Promise<SendEmailResult>, [SendEmailInput]>;
  let workspace: TestWorkspace;
  let tenantId: number;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
    outbox = app.get(EmailOutboxService);
    sendEmail = jest.spyOn(app.get(EmailService), 'sendEmail');
    workspace = await TestWorkspace.create(server);
    await verifyWithoutEmail(prisma, workspace.email);
    ({ tenantId } = await prisma.user.findUniqueOrThrow({
      where: { email: workspace.email },
    }));
  });

  beforeEach(() => {
    sendEmail.mockReset().mockResolvedValue(SENT);
  });

  afterAll(async () => {
    await app.close();
  });

  const queue = (expiresAt?: Date) =>
    outbox.queue(prisma, {
      tenantId,
      kind: 'invitation',
      recipient: 'client@example.com',
      subject: 'Sujet',
      text: 'secret-link',
      html: '<p>secret-link</p>',
      expiresAt,
    });
  const read = (id: number) =>
    prisma.emailMessage.findUniqueOrThrow({ where: { id } });
  const makeDue = (id: number) =>
    prisma.emailMessage.update({
      where: { id },
      data: { nextAttemptAt: new Date(0) },
    });

  it('sends the email, then forgets its content', async () => {
    const id = await queue();

    expect(await outbox.deliver(id)).toBe('SENT');
    expect(await read(id)).toMatchObject({
      status: 'SENT',
      attempts: 1,
      providerMessageId: 'provider-id',
      content: null,
    });
  });

  it('writes nothing when the change it announces is canceled', async () => {
    const before = await prisma.emailMessage.count({ where: { tenantId } });

    await expect(
      prisma.$transaction(async (tx) => {
        await outbox.queue(tx, {
          tenantId,
          kind: 'invitation',
          recipient: 'client@example.com',
          subject: 'Sujet',
          text: '',
          html: '',
        });
        throw new Error('canceled');
      }),
    ).rejects.toThrow('canceled');

    expect(await prisma.emailMessage.count({ where: { tenantId } })).toBe(
      before,
    );
  });

  it('sends it once when several processes try at the same time', async () => {
    const id = await queue();
    await Promise.all(Array.from({ length: 8 }, () => outbox.deliver(id)));

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((await read(id)).status).toBe('SENT');
  });

  it('tries again later, with the same key for the provider', async () => {
    sendEmail.mockRejectedValueOnce(new Error('Provider is down'));
    const id = await queue();

    expect(await outbox.deliver(id)).toBe('PENDING');
    const failed = await read(id);
    expect(failed.lastError).toBe('Provider is down');
    expect(failed.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    // Not yet.
    await outbox.deliver(id);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    await makeDue(id);
    await outbox.deliverDue();
    expect((await read(id)).status).toBe('SENT');
    const keys = sendEmail.mock.calls.map(([input]) => input.idempotencyKey);
    expect(keys[0]).toBeDefined();
    expect(keys[1]).toBe(keys[0]);
  });

  it('gives up after six attempts', async () => {
    sendEmail.mockRejectedValue(new Error('Provider is down'));
    const id = await queue();

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect(await outbox.deliver(id)).toBe('PENDING');
      await makeDue(id);
    }
    expect(await outbox.deliver(id)).toBe('FAILED');
    expect(await read(id)).toMatchObject({ attempts: 6, content: null });

    await makeDue(id);
    await outbox.deliver(id);
    expect(sendEmail).toHaveBeenCalledTimes(6);
  });

  it('does not repeat an email that the provider refuses', async () => {
    sendEmail.mockRejectedValue(new EmailRejectedError('Invalid address'));
    const id = await queue();

    expect(await outbox.deliver(id)).toBe('FAILED');
    expect((await read(id)).lastError).toBe('Invalid address');
  });

  it('takes over an email left by a process that stopped', async () => {
    const id = await queue();
    await prisma.emailMessage.update({
      where: { id },
      data: { attempts: 1, nextAttemptAt: new Date(Date.now() - 1000) },
    });

    await outbox.deliverDue();
    expect((await read(id)).status).toBe('SENT');
  });

  it('does not send a link that has expired', async () => {
    const id = await queue(new Date(Date.now() - 1));

    expect(await outbox.deliver(id)).toBe('FAILED');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  describe('of an invoice', () => {
    async function invoiceId(): Promise<number> {
      const { id } = await workspace.subscribe(await workspace.plan());
      const [invoice] = await workspace.invoices(id);
      return invoice.id;
    }

    const auditCount = (entityId: number) =>
      prisma.auditLog.count({
        where: { tenantId, action: 'invoice.email_sent', entityId },
      });

    it('attaches the PDF, also on a later attempt', async () => {
      const id = await invoiceId();
      sendEmail.mockRejectedValueOnce(new Error('Provider is down'));

      const res = await workspace.admin
        .post(`/invoices/${id}/send-email`)
        .expect(201);
      expect(res.body).toMatchObject({ sent: false, status: 'PENDING' });
      expect(await auditCount(id)).toBe(0);

      const email = await prisma.emailMessage.findFirstOrThrow({
        where: { invoiceId: id },
      });
      await makeDue(email.id);
      await outbox.deliver(email.id);

      const [input] = sendEmail.mock.calls[1];
      expect(
        Buffer.from(input.attachments?.[0].content ?? '').toString(
          'latin1',
          0,
          5,
        ),
      ).toBe('%PDF-');
      expect(await auditCount(id)).toBe(1);

      const listed = await workspace.admin
        .get(`/invoices/${id}/emails`)
        .expect(200);
      expect(listed.body).toEqual([
        expect.objectContaining({ status: 'SENT', attempts: 2 }),
      ]);
      expect(JSON.stringify(listed.body)).not.toContain('content');
    });

    it('limits how often a customer receives the same one', async () => {
      const id = await invoiceId();
      const send = () => workspace.admin.post(`/invoices/${id}/send-email`);

      for (let count = 0; count < 5; count += 1) {
        await send().expect(201);
      }
      await send().expect(429);
    });
  });
});
