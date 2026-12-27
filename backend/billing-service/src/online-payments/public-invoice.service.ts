import { Injectable, NotFoundException } from '@nestjs/common';
import { InvoiceStatus, OnlinePaymentStatus } from '@prisma/client';
import { TenantWork } from '../common/tenant/tenant-work';
import { toLocale } from '../email/email-template';
import { InvoicePdfService } from '../invoices/invoice-pdf.service';
import { remainingAmount } from '../invoices/invoice-settlement';
import { PrismaService } from '../prisma.service';
import { PublicInvoiceDto } from './dto/public-invoice.dto';
import { OnlinePaymentsService } from './online-payments.service';

/**
 * What the holder of the secret address of an invoice can do. The address gives
 * access to this invoice only, never to the others of the customer.
 */
@Injectable()
export class PublicInvoiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantWork: TenantWork,
  ) {}

  async view(token: string): Promise<PublicInvoiceDto> {
    const found = await this.find(token);
    const payments = await this.paymentsOf(found.tenantId);
    // Back from the payment page, before the event of Stripe.
    await payments.refresh(found.id);
    const invoice = await this.find(token);
    const [account, current, autoPay, contested] = await Promise.all([
      payments.findActiveAccount(),
      payments.findCurrent(invoice.id),
      payments.findAutoPay(invoice.customerId),
      this.prisma.invoiceRegularization.count({
        where: { invoiceId: invoice.id, resolvedAt: null },
      }),
    ]);
    const remaining = Math.max(remainingAmount(invoice), 0);
    const isDue =
      remaining > 0 &&
      (invoice.status === InvoiceStatus.ISSUED ||
        invoice.status === InvoiceStatus.OVERDUE);
    const isProcessing = current?.status === OnlinePaymentStatus.PROCESSING;

    return {
      companyName: invoice.tenant.settings?.companyName ?? invoice.tenant.name,
      companyEmail: invoice.tenant.settings?.billingEmail ?? null,
      customerName: invoice.customer.name,
      locale: toLocale(invoice.customer.locale),
      invoiceNumber: invoice.invoiceNumber,
      status: invoice.status,
      currency: invoice.currency,
      amountDue: invoice.amountDue,
      amountPaid: invoice.amountPaid,
      amountCredited: invoice.amountCredited,
      remainingAmount: remaining,
      issuedAt: invoice.issuedAt,
      dueAt: invoice.dueAt,
      isPaymentProcessing: isProcessing,
      canPay: account !== null && isDue && !isProcessing && contested === 0,
      isTestMode: account !== null && !account.isLive,
      autoPay: {
        isEnabled: autoPay.isAutoPayEnabled,
        method: autoPay.paymentMethodLabel,
      },
    };
  }

  async getPdf(token: string) {
    const { id, tenantId } = await this.find(token);
    const pdfs = await this.tenantWork.resolve(InvoicePdfService, tenantId);

    return pdfs.generateInvoicePdf(id);
  }

  async startCheckout(token: string, savesMethod: boolean) {
    const invoice = await this.find(token);

    return (await this.paymentsOf(invoice.tenantId)).startCheckout(
      invoice,
      token,
      savesMethod,
    );
  }

  async stopAutoPay(token: string): Promise<void> {
    const { customerId, tenantId } = await this.find(token);
    await (await this.paymentsOf(tenantId)).stopAutoPay(customerId);
  }

  private paymentsOf(tenantId: number): Promise<OnlinePaymentsService> {
    return this.tenantWork.resolve(OnlinePaymentsService, tenantId);
  }

  private async find(token: string) {
    const link = await this.prisma.invoiceLink.findUnique({
      where: { token },
      select: {
        invoice: {
          include: { customer: true, tenant: { include: { settings: true } } },
        },
      },
    });

    if (!link || link.invoice.tenant.closedAt) {
      throw new NotFoundException('This link is not valid any more');
    }

    return link.invoice;
  }
}
