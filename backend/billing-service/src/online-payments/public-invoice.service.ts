import { Injectable, NotFoundException } from '@nestjs/common';
import { TenantWork } from '../common/tenant/tenant-work';
import { getFrontendUrl } from '../config/env';
import { toLocale } from '../email/email-template';
import { InvoicePdfService } from '../invoices/invoice-pdf.service';
import { portalUrl } from '../portal/portal-access';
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
    const [payment, autoPay] = await Promise.all([
      payments.describe(invoice),
      payments.findAutoPay(invoice.customerId),
    ]);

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
      issuedAt: invoice.issuedAt,
      dueAt: invoice.dueAt,
      ...payment,
      portalUrl: invoice.tenant.settings && portalUrl(invoice.tenant.settings),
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
      (result) => `${getFrontendUrl()}/pay?result=${result}#${token}`,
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
