import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Customer, EmailStatus, Invoice, Prisma } from '@prisma/client';
import { EmailVerificationService } from '../auth/email-verification.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { getEmailMode } from '../config/env';
import {
  EmailOutboxService,
  type EmailText,
} from '../email/email-outbox.service';
import { EMAIL_SUMMARY } from '../email/email-history';
import { toLocale } from '../email/email-template';
import { EmailProvider } from '../email/email.types';
import { PrismaService } from '../prisma.service';
import { TenantSettingsService } from '../tenant-settings/tenant-settings.service';
import { EmailWordingsService } from './email-wordings.service';
import {
  EmailContext,
  invoiceEmail,
  invoiceReminderEmail,
  paymentFailureEmail,
} from './invoice-emails';
import { remainingAmount } from './invoice-settlement';
import { InvoiceLinksService } from './invoice-links.service';
import { InvoicePdfService } from './invoice-pdf.service';

export type SendInvoiceEmailResult = {
  /** False when the first attempt failed: see `status`. */
  sent: boolean;
  /** PENDING: it is retried automatically. FAILED: it never will be. */
  status: EmailStatus;
  provider: EmailProvider;
  recipient: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** Protects the customers, and the reputation of the sending domain. */
const MAX_PER_INVOICE_PER_DAY = 5;
const MAX_PER_TENANT_PER_DAY = 500;

@Injectable()
export class InvoiceEmailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly emailVerification: EmailVerificationService,
    private readonly outbox: EmailOutboxService,
    private readonly invoicePdfService: InvoicePdfService,
    private readonly tenantSettingsService: TenantSettingsService,
    private readonly invoiceLinks: InvoiceLinksService,
    private readonly wordings: EmailWordingsService,
  ) {}

  async sendInvoiceEmail(invoiceId: number): Promise<SendInvoiceEmailResult> {
    const tenantId = this.tenantContext.getTenantId();
    const requestedByUserId = this.tenantContext.getActorUserId();
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, tenantId },
      include: { customer: true },
    });

    if (!invoice) {
      throw invoiceNotFound(invoiceId);
    }

    await this.emailVerification.assertVerified(requestedByUserId);
    await this.assertWithinLimits(tenantId, invoiceId);

    const emailId = await this.queue(invoice, { requestedByUserId });
    const status = await this.outbox.deliver(emailId);

    return {
      sent: status === EmailStatus.SENT || status === EmailStatus.SKIPPED,
      status,
      provider: getEmailMode(),
      recipient: invoice.customer.email,
    };
  }

  /**
   * Writes the email of an invoice, with its PDF. It is not sent yet. A reminder
   * says what remains to pay.
   */
  async queue(
    invoice: Invoice & {
      customer: Pick<Customer, 'email' | 'locale' | 'name'>;
    },
    {
      isPaymentFailure = false,
      reminderDay,
      requestedByUserId,
    }: {
      isPaymentFailure?: boolean;
      reminderDay?: number;
      requestedByUserId?: number;
    } = {},
  ): Promise<number> {
    const [pdf, { billingEmail }, content] = await Promise.all([
      this.invoicePdfService.generateInvoicePdf(invoice.id),
      this.tenantSettingsService.getCurrentTenantSettingsEntity(),
      this.write(invoice, { isPaymentFailure, reminderDay }),
    ]);

    return this.outbox.queue(this.prisma, {
      tenantId: invoice.tenantId,
      kind: isPaymentFailure
        ? 'payment_failure'
        : reminderDay !== undefined
          ? 'invoice_reminder'
          : 'invoice',
      invoiceId: invoice.id,
      reminderDay,
      requestedByUserId,
      recipient: invoice.customer.email,
      // The tenant chooses this address freely, so it must never be the sender:
      // any workspace could then send mail as someone else.
      replyTo: billingEmail,
      ...content,
      attachments: [
        {
          filename: pdf.filename,
          contentType: 'application/pdf',
          content: pdf.buffer,
        },
      ],
    });
  }

  /** What the email says, with what remains to pay and the wordings of now. */
  async write(
    invoice: Invoice & { customer: Pick<Customer, 'locale' | 'name'> },
    {
      isPaymentFailure,
      reminderDay,
    }: { isPaymentFailure: boolean; reminderDay?: number },
  ): Promise<EmailText> {
    const statedAmount = remainingAmount(invoice);
    const locale = toLocale(invoice.customer.locale);
    const [{ companyName }, payUrl, method, wordings] = await Promise.all([
      this.tenantSettingsService.getCurrentTenantSettingsEntity(),
      this.invoiceLinks.getPaymentUrl(invoice),
      statedAmount > 0 ? this.findAutoPayMethod(invoice.customerId) : null,
      this.wordings.findCustom(locale),
    ]);
    const context: EmailContext = {
      locale,
      sender: companyName,
      customerName: invoice.customer.name,
      invoice,
      wordings,
      payUrl,
    };

    return {
      ...(isPaymentFailure
        ? paymentFailureEmail(context)
        : reminderDay !== undefined
          ? invoiceReminderEmail(context)
          : invoiceEmail(context, method)),
      statedAmount,
    };
  }

  /** What will be charged on the due date, so that the customer is told. */
  private async findAutoPayMethod(customerId: number): Promise<string | null> {
    const customer = await this.prisma.stripeCustomer.findFirst({
      where: {
        customerId,
        tenantId: this.tenantContext.getTenantId(),
        autoPaySince: { not: null },
      },
      select: { paymentMethodLabel: true },
    });

    return customer?.paymentMethodLabel ?? null;
  }

  /** How many more emails the company can send to its customers today. */
  async getDailyAllowance(): Promise<number> {
    const sent = await this.prisma.emailMessage.count({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        ...sentToday(),
      },
    });

    return Math.max(MAX_PER_TENANT_PER_DAY - sent, 0);
  }

  /** The emails of an invoice, the most recent first. */
  async findEmails(invoiceId: number) {
    const tenantId = this.tenantContext.getTenantId();
    const invoice = await this.prisma.invoice.count({
      where: { id: invoiceId, tenantId },
    });

    if (invoice === 0) {
      throw invoiceNotFound(invoiceId);
    }

    return this.prisma.emailMessage.findMany({
      where: { tenantId, invoiceId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
      select: EMAIL_SUMMARY,
    });
  }

  private async assertWithinLimits(
    tenantId: number,
    invoiceId: number,
  ): Promise<void> {
    const [forInvoice, allowance] = await Promise.all([
      this.prisma.emailMessage.count({
        where: { tenantId, invoiceId, ...sentToday() },
      }),
      this.getDailyAllowance(),
    ]);

    if (forInvoice >= MAX_PER_INVOICE_PER_DAY || allowance === 0) {
      throw new HttpException(
        forInvoice >= MAX_PER_INVOICE_PER_DAY
          ? `This invoice was already sent ${MAX_PER_INVOICE_PER_DAY} times in 24 hours`
          : `A workspace can send ${MAX_PER_TENANT_PER_DAY} invoice emails in 24 hours`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

function sentToday() {
  return {
    kind: { in: ['invoice', 'invoice_reminder'] },
    createdAt: { gt: new Date(Date.now() - DAY_MS) },
  } satisfies Prisma.EmailMessageWhereInput;
}

function invoiceNotFound(id: number): NotFoundException {
  return new NotFoundException(`Invoice with id=${id} not found`);
}
