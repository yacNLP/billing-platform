import { Injectable, Logger } from '@nestjs/common';
import { InvoiceStatus, Prisma } from '@prisma/client';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { processEach, summarize } from '../common/process-each';
import { TenantContext } from '../common/tenant/tenant.context';
import { areEmailsEnabled } from '../config/env';
import { EmailOutboxService } from '../email/email-outbox.service';
import { PrismaService } from '../prisma.service';
import { InvoiceEmailService } from './invoice-email.service';
import { remainingAmount } from './invoice-settlement';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOTHING: JobSummary = { scanned: 0, updated: 0, skipped: 0, failed: 0 };

/** The emails that a company chose to send without a click. Off by default. */
@Injectable()
export class AutomaticEmailsService {
  private readonly logger = new Logger(AutomaticEmailsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly invoiceEmails: InvoiceEmailService,
    private readonly outbox: EmailOutboxService,
  ) {}

  /** The invoices created since the company turned this on, once each. */
  async sendNewInvoices(): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();
    const since = (await this.getSettings(tenantId))?.autoSendInvoicesSince;

    // With EMAIL_MODE=noop, an invoice must not look as if it had been sent.
    if (!since || !areEmailsEnabled()) {
      return NOTHING;
    }

    const invoices = await this.prisma.invoice.findMany({
      where: {
        ...this.unpaid(tenantId),
        createdAt: { gte: since },
        emails: { none: { kind: 'invoice' } },
      },
      include: {
        customer: { select: { email: true, locale: true, name: true } },
      },
      orderBy: { id: 'asc' },
      take: await this.invoiceEmails.getDailyAllowance(),
    });
    const result = await processEach(
      invoices,
      'send invoice',
      this.logger,
      async (invoice) => {
        this.outbox.deliverSoon(await this.invoiceEmails.queue(invoice));
        return true;
      },
    );

    return summarize('send invoices', invoices.length, result, this.logger);
  }

  /**
   * At most one reminder of an invoice at each run: the last of its days that
   * has come. The days that came before the company chose them are skipped.
   */
  async sendReminders(now = new Date()): Promise<JobSummary> {
    const tenantId = this.tenantContext.getTenantId();
    const settings = await this.getSettings(tenantId);
    const { reminderDays = [], remindersSince } = settings ?? {};

    if (!remindersSince || reminderDays.length === 0 || !areEmailsEnabled()) {
      return NOTHING;
    }

    const firstDay = Math.min(...reminderDays);
    const invoices = await this.prisma.invoice.findMany({
      where: {
        ...this.unpaid(tenantId),
        dueAt: { lte: new Date(now.getTime() - firstDay * DAY_MS) },
        customer: { areRemindersEnabled: true },
      },
      include: {
        customer: { select: { email: true, locale: true, name: true } },
        emails: {
          where: { reminderDay: { not: null } },
          orderBy: { reminderDay: 'desc' },
          take: 1,
          select: { reminderDay: true },
        },
      },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    });
    const due = invoices.flatMap((invoice) => {
      const isDue = (day: number) =>
        invoice.dueAt.getTime() + day * DAY_MS <= now.getTime();
      const day = Math.max(...reminderDays.filter(isDue));
      const cameAt = invoice.dueAt.getTime() + day * DAY_MS;
      const last = invoice.emails[0]?.reminderDay ?? -Infinity;

      return remainingAmount(invoice) > 0 &&
        cameAt >= remindersSince.getTime() &&
        day > last
        ? [{ invoice, id: invoice.id, day }]
        : [];
    });
    const allowed = due.slice(0, await this.invoiceEmails.getDailyAllowance());
    const result = await processEach(
      allowed,
      'send reminder',
      this.logger,
      async ({ invoice, day }) => {
        try {
          this.outbox.deliverSoon(
            await this.invoiceEmails.queue(invoice, { reminderDay: day }),
          );
          return true;
        } catch (error: unknown) {
          // Already queued by a run that another process took over.
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          ) {
            return false;
          }

          throw error;
        }
      },
    );

    return summarize('send reminders', due.length, result, this.logger);
  }

  private getSettings(tenantId: number) {
    return this.prisma.tenantSettings.findUnique({ where: { tenantId } });
  }

  /** Not an invoice whose period is contested, until an admin decides. */
  private unpaid(tenantId: number) {
    return {
      tenantId,
      status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE] },
      regularizations: { none: { resolvedAt: null } },
      // Nor one whose payment is on its way.
      onlinePayments: { none: { status: 'PROCESSING' } },
    } satisfies Prisma.InvoiceWhereInput;
  }
}
