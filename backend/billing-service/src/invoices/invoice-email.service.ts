import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EmailStatus, Prisma } from '@prisma/client';
import { EmailVerificationService } from '../auth/email-verification.service';
import { TenantContext } from '../common/tenant/tenant.context';
import { getEmailMode } from '../config/env';
import { EmailOutboxService } from '../email/email-outbox.service';
import { renderEmail, toLocale } from '../email/email-template';
import { EmailProvider } from '../email/email.types';
import { PrismaService } from '../prisma.service';
import { TenantSettingsService } from '../tenant-settings/tenant-settings.service';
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

const EMAIL_SUMMARY = {
  id: true,
  recipient: true,
  status: true,
  attempts: true,
  lastError: true,
  createdAt: true,
  sentAt: true,
} satisfies Prisma.EmailMessageSelect;

@Injectable()
export class InvoiceEmailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly emailVerification: EmailVerificationService,
    private readonly outbox: EmailOutboxService,
    private readonly invoicePdfService: InvoicePdfService,
    private readonly tenantSettingsService: TenantSettingsService,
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

    const [pdf, settings] = await Promise.all([
      this.invoicePdfService.generateInvoicePdf(invoice.id),
      this.tenantSettingsService.getCurrentTenantSettingsEntity(),
    ]);
    const { invoiceNumber, customer } = invoice;
    const locale = toLocale(customer.locale);
    const text =
      locale === 'en'
        ? {
            title: `Invoice ${invoiceNumber}`,
            paragraphs: [
              'Hello,',
              `Please find invoice ${invoiceNumber} from ${settings.companyName} attached.`,
              'Thank you.',
            ],
          }
        : {
            title: `Facture ${invoiceNumber}`,
            paragraphs: [
              'Bonjour,',
              `Vous trouverez ci-jointe la facture ${invoiceNumber} de ${settings.companyName}.`,
              'Merci.',
            ],
          };
    const emailId = await this.outbox.queue(this.prisma, {
      tenantId,
      kind: 'invoice',
      invoiceId,
      requestedByUserId,
      recipient: customer.email,
      // The tenant chooses this address freely, so it must never be the sender:
      // any workspace could then send mail as someone else.
      replyTo: settings.billingEmail,
      subject: text.title,
      ...renderEmail({ locale, sender: settings.companyName, ...text }),
      attachments: [
        {
          filename: pdf.filename,
          contentType: 'application/pdf',
          content: pdf.buffer,
        },
      ],
    });
    const status = await this.outbox.deliver(emailId);

    return {
      sent: status === EmailStatus.SENT || status === EmailStatus.SKIPPED,
      status,
      provider: getEmailMode(),
      recipient: customer.email,
    };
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
    const today = {
      tenantId,
      kind: 'invoice',
      createdAt: { gt: new Date(Date.now() - DAY_MS) },
    };
    const [forInvoice, forTenant] = await Promise.all([
      this.prisma.emailMessage.count({ where: { ...today, invoiceId } }),
      this.prisma.emailMessage.count({ where: today }),
    ]);

    if (
      forInvoice >= MAX_PER_INVOICE_PER_DAY ||
      forTenant >= MAX_PER_TENANT_PER_DAY
    ) {
      throw new HttpException(
        forInvoice >= MAX_PER_INVOICE_PER_DAY
          ? `This invoice was already sent ${MAX_PER_INVOICE_PER_DAY} times in 24 hours`
          : `A workspace can send ${MAX_PER_TENANT_PER_DAY} invoice emails in 24 hours`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

function invoiceNotFound(id: number): NotFoundException {
  return new NotFoundException(`Invoice with id=${id} not found`);
}
