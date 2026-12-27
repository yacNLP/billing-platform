import { Injectable, Logger } from '@nestjs/common';
import { EmailMessage, EmailStatus, Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { errorMessage } from '../common/error.util';
import { getEmailMode } from '../config/env';
import { reportError } from '../monitoring/error-reporting';
import { PrismaService } from '../prisma.service';
import { EmailRejectedError, EmailService } from './email.service';
import type { EmailAttachment } from './email.types';

export type EmailKind =
  | 'password_reset'
  | 'email_verification'
  | 'invitation'
  | 'security_notice'
  | 'trial_ending'
  | 'invoice'
  | 'invoice_reminder'
  | 'payment_failure'
  | 'portal_access'
  | 'job_failure';

export type EmailText = {
  subject: string;
  text: string;
  html: string;
  /** What it says is due: it is written again when this changes. */
  statedAmount?: number;
};

export type OutgoingEmail = EmailText & {
  tenantId: number;
  kind: EmailKind;
  recipient: string;
  replyTo?: string;
  attachments?: EmailAttachment[];
  invoiceId?: number;
  customerId?: number;
  /** Which automatic reminder of the invoice: each one is sent once. */
  reminderDay?: number;
  requestedByUserId?: number;
  /** Not sent afterwards, as with a link that has expired. */
  expiresAt?: Date;
};

type StoredContent = Omit<EmailText, 'subject'> & {
  replyTo?: string;
  /** How many times it was written again. */
  revision?: number;
  /** In base64. */
  attachments: { filename: string; contentType: string; content: string }[];
};

export type WaitingEmail = Pick<
  EmailMessage,
  | 'tenantId'
  | 'invoiceId'
  | 'reminderDay'
  | 'requestedByUserId'
  | 'createdAt'
  | 'kind'
> & { statedAmount?: number };
/** Why it must not be sent any more, or what it has to say instead. */
export type EmailVerdict =
  { outdated: string } | { rewritten: EmailText } | Record<string, never>;
type EmailCheck = (email: WaitingEmail) => Promise<EmailVerdict>;

/** About the account of a person, who can belong to other companies. */
const ACCOUNT_KINDS: string[] = [
  'password_reset',
  'email_verification',
  'security_notice',
] satisfies EmailKind[];
const MINUTE_MS = 60_000;
/** Minutes before each new attempt. The email is given up after the last one. */
const RETRY_DELAYS = [1, 5, 30, 120, 720];
/** A process that stops while it sends leaves the email to another one. */
const RESERVATION_MS = 5 * MINUTE_MS;
const BATCH_SIZE = 20;

/**
 * Emails are written in the transaction of what they announce, then sent. An
 * email is therefore never lost, nor sent for a change that was canceled. What
 * it says is checked again before each attempt, which can come hours later.
 */
@Injectable()
export class EmailOutboxService {
  private readonly logger = new Logger(EmailOutboxService.name);
  private readonly checks = new Map<string, EmailCheck>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  /** For the emails whose subject can change while they wait. */
  checkBeforeSending(kinds: EmailKind[], check: EmailCheck): void {
    kinds.forEach((kind) => this.checks.set(kind, check));
  }

  async queue(
    tx: Prisma.TransactionClient,
    {
      text,
      html,
      statedAmount,
      replyTo,
      attachments = [],
      ...email
    }: OutgoingEmail,
  ): Promise<number> {
    const content: StoredContent = {
      text,
      html,
      ...(statedAmount === undefined ? {} : { statedAmount }),
      ...(replyTo ? { replyTo } : {}),
      attachments: attachments.map((attachment) => ({
        ...attachment,
        content: Buffer.from(attachment.content).toString('base64'),
      })),
    };
    const { id } = await tx.emailMessage.create({
      data: { ...email, content },
      select: { id: true },
    });

    return id;
  }

  /** Sends without waiting. A failure is retried, and never reaches the caller. */
  deliverSoon(id: number): void {
    void this.deliver(id);
  }

  /** One attempt, and the status of the email afterwards. */
  async deliver(id: number): Promise<EmailStatus> {
    try {
      return (await this.attempt(id)) ?? (await this.getStatus(id));
    } catch (error: unknown) {
      // The database failed: the reservation ends, then the email is retried.
      reportError(error, { operation: 'email delivery' });
      this.logger.error(`email id=${id} failed: ${errorMessage(error)}`);
      return EmailStatus.PENDING;
    }
  }

  /** The emails whose time has come: new attempts, and interrupted ones. */
  async deliverDue(): Promise<number> {
    const due = await this.prisma.emailMessage.findMany({
      where: {
        status: EmailStatus.PENDING,
        nextAttemptAt: { lte: new Date() },
      },
      orderBy: { nextAttemptAt: 'asc' },
      take: BATCH_SIZE,
      select: { id: true },
    });

    for (const { id } of due) {
      await this.deliver(id);
    }

    return due.length;
  }

  private async getStatus(id: number): Promise<EmailStatus> {
    const { status } = await this.prisma.emailMessage.findUniqueOrThrow({
      where: { id },
      select: { status: true },
    });

    return status;
  }

  /** Null when another process has the email, or when it is finished. */
  private async attempt(id: number): Promise<EmailStatus | null> {
    const now = new Date();
    const reserved = await this.prisma.emailMessage.updateMany({
      where: { id, status: EmailStatus.PENDING, nextAttemptAt: { lte: now } },
      data: {
        attempts: { increment: 1 },
        nextAttemptAt: new Date(now.getTime() + RESERVATION_MS),
      },
    });

    if (reserved.count === 0) {
      return null;
    }

    const message = await this.prisma.emailMessage.findUniqueOrThrow({
      where: { id },
      include: {
        invoice: { select: { invoiceNumber: true } },
        tenant: { select: { closedAt: true } },
      },
    });

    if (message.expiresAt && message.expiresAt <= now) {
      return this.giveUp(id, 'Not sent in time');
    }

    try {
      const verdict = await this.check(message);

      if ('outdated' in verdict) {
        return await this.drop(id, verdict.outdated);
      }

      const { subject, text, html, replyTo, attachments, revision } =
        'rewritten' in verdict
          ? await this.rewrite(message, verdict.rewritten)
          : { ...(message.content as StoredContent), subject: message.subject };
      const { messageId, provider } = await this.emailService.sendEmail({
        to: message.recipient,
        subject,
        text,
        html,
        replyTo,
        attachments: attachments.map((attachment) => ({
          ...attachment,
          content: Buffer.from(attachment.content, 'base64'),
        })),
        // The provider ignores a second request with the same key, when its
        // first answer was lost. It refuses the same key with another content.
        idempotencyKey: [
          `email-${message.createdAt.getTime()}-${id}`,
          ...(revision ? [revision] : []),
        ].join('-'),
      });

      // Not awaited here: a failure of the database is not one of the provider.
      return this.finish(
        message,
        provider === 'noop' ? EmailStatus.SKIPPED : EmailStatus.SENT,
        messageId,
      );
    } catch (error: unknown) {
      const reason = errorMessage(error).slice(0, 500);
      const delay = RETRY_DELAYS.at(message.attempts - 1);

      if (error instanceof EmailRejectedError || delay === undefined) {
        // Not the error itself: the provider can quote the address.
        reportError(new Error('Email given up'), {
          operation: 'email delivery',
          tenantId: message.tenantId,
        });
        return this.giveUp(id, reason);
      }

      this.logger.warn(
        `email id=${id} attempt=${message.attempts} failed, next in ${delay} min`,
      );
      await this.prisma.emailMessage.update({
        where: { id },
        data: {
          nextAttemptAt: new Date(Date.now() + delay * MINUTE_MS),
          lastError: reason,
        },
      });

      return EmailStatus.PENDING;
    }
  }

  private async check(
    message: EmailMessage & { tenant: { closedAt: Date | null } },
  ): Promise<EmailVerdict> {
    if (message.tenant.closedAt && !ACCOUNT_KINDS.includes(message.kind)) {
      return { outdated: 'This company is closed' };
    }

    const { statedAmount } = message.content as StoredContent;

    return (
      (await this.checks.get(message.kind)?.({ ...message, statedAmount })) ??
      {}
    );
  }

  /** Kept, so that the next attempts say the same with the same key. */
  private async rewrite(
    message: EmailMessage,
    { subject, ...text }: EmailText,
  ): Promise<StoredContent & { subject: string }> {
    const previous = message.content as StoredContent;
    const content = {
      ...previous,
      ...text,
      revision: (previous.revision ?? 0) + 1,
    };
    await this.prisma.emailMessage.update({
      where: { id: message.id },
      data: { subject, content },
    });

    return { ...content, subject };
  }

  private async finish(
    message: {
      id: number;
      tenantId: number;
      invoiceId: number | null;
      kind: string;
      invoice: { invoiceNumber: string } | null;
      recipient: string;
      requestedByUserId: number | null;
    },
    status: EmailStatus,
    providerMessageId: string | null,
  ): Promise<EmailStatus> {
    await this.prisma.$transaction(async (tx) => {
      await tx.emailMessage.update({
        where: { id: message.id },
        data: {
          status,
          providerMessageId,
          sentAt: status === EmailStatus.SENT ? new Date() : null,
          lastError: null,
          content: Prisma.DbNull,
        },
      });

      if (message.invoiceId !== null) {
        await tx.auditLog.create({
          data: {
            tenantId: message.tenantId,
            actorUserId: message.requestedByUserId,
            action: AuditLogAction.InvoiceEmailSent,
            entityType: AuditLogEntityType.Invoice,
            entityId: message.invoiceId,
            metadata: {
              invoiceNumber: message.invoice?.invoiceNumber,
              recipient: message.recipient,
              kind: message.kind,
              provider: getEmailMode(),
              messageId: providerMessageId,
            },
          },
        });
      }
    });

    return status;
  }

  /** Not a failure: the email stays in the history, with the reason. */
  private async drop(id: number, reason: string): Promise<EmailStatus> {
    this.logger.log(`email id=${id} not sent: ${reason}`);
    await this.prisma.emailMessage.update({
      where: { id },
      data: {
        status: EmailStatus.SKIPPED,
        lastError: reason,
        content: Prisma.DbNull,
      },
    });

    return EmailStatus.SKIPPED;
  }

  private async giveUp(id: number, reason: string): Promise<EmailStatus> {
    this.logger.error(`email id=${id} given up`);
    await this.prisma.emailMessage.update({
      where: { id },
      data: {
        status: EmailStatus.FAILED,
        lastError: reason,
        content: Prisma.DbNull,
      },
    });

    return EmailStatus.FAILED;
  }
}
