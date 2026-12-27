import type { DocumentSnapshot } from '../invoices/invoice-snapshot';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Invoice, InvoiceStatus, Prisma } from '@prisma/client';
import type { Paginated } from '../common/dto/paginated.type';
import { TenantContext } from '../common/tenant/tenant.context';
import {
  GeneratedInvoicePdf,
  InvoicePdfService,
} from '../invoices/invoice-pdf.service';
import { remainingAmount } from '../invoices/invoice-settlement';
import { OnlinePaymentsService } from '../online-payments/online-payments.service';
import { PrismaService } from '../prisma.service';
import {
  PORTAL_PAGE_SIZE,
  PortalInvoiceDetailsDto,
  PortalInvoiceDto,
  PortalMovementDto,
} from './dto/portal.dto';
import { portalUrl } from './portal-access';

const INVOICE_OF = {
  invoice: { select: { id: true, invoiceNumber: true } },
} satisfies Prisma.PaymentInclude & Prisma.RefundInclude;

/** The invoices of a customer, and the money that they gave or got back. */
@Injectable()
export class PortalBillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly pdfs: InvoicePdfService,
    private readonly payments: OnlinePaymentsService,
  ) {}

  async findInvoices(
    customerId: number,
    page = 1,
  ): Promise<Paginated<PortalInvoiceDto>> {
    const where = this.ownedBy(customerId);
    const [total, invoices] = await this.prisma.$transaction([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({
        where,
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * PORTAL_PAGE_SIZE,
        take: PORTAL_PAGE_SIZE,
      }),
    ]);

    return paginated(invoices.map(toInvoice), total, page);
  }

  async getInvoice(
    customerId: number,
    id: number,
  ): Promise<PortalInvoiceDetailsDto> {
    await this.find(customerId, id);
    // Back from the payment page, before the event of Stripe.
    await this.payments.refresh(id);
    const invoice = await this.prisma.invoice.findFirstOrThrow({
      where: { id, ...this.ownedBy(customerId) },
      include: {
        lines: {
          orderBy: { position: 'asc' },
          select: {
            description: true,
            quantity: true,
            unitAmount: true,
            discountAmount: true,
            amount: true,
            vatRate: true,
          },
        },
        creditNotes: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            creditNoteNumber: true,
            amount: true,
            issuedAt: true,
          },
        },
      },
    });
    const { canPay, isPaymentProcessing, isTestMode } =
      await this.payments.describe(invoice);

    return {
      ...toInvoice(invoice),
      amountExclTax: invoice.amountExclTax,
      amountTax: invoice.amountTax,
      amountPaid: invoice.amountPaid,
      amountCredited: invoice.amountCredited,
      canPay,
      isPaymentProcessing,
      isTestMode,
      bankAccount: canPay
        ? null
        : ((invoice.snapshot as DocumentSnapshot | null)?.bankAccount ?? null),
      lines: invoice.lines,
      creditNotes: invoice.creditNotes,
    };
  }

  async getInvoicePdf(
    customerId: number,
    id: number,
  ): Promise<GeneratedInvoicePdf> {
    await this.find(customerId, id);

    return this.pdfs.generateInvoicePdf(id);
  }

  async getCreditNotePdf(
    customerId: number,
    id: number,
    creditNoteId: number,
  ): Promise<GeneratedInvoicePdf> {
    await this.find(customerId, id);

    return this.pdfs.generateCreditNotePdf(id, creditNoteId);
  }

  async pay(
    customerId: number,
    id: number,
    savesMethod: boolean,
  ): Promise<{ url: string }> {
    const invoice = await this.find(customerId, id);
    const settings = await this.prisma.tenantSettings.findUniqueOrThrow({
      where: { tenantId: invoice.tenantId },
    });

    return this.payments.startCheckout(
      invoice,
      (result) => `${portalUrl(settings)}/invoices/${id}?result=${result}`,
      savesMethod,
    );
  }

  /** Payments and refunds together, the most recent first. */
  async findMovements(
    customerId: number,
    page = 1,
  ): Promise<Paginated<PortalMovementDto>> {
    const where = { invoice: this.ownedBy(customerId) };
    const [payments, refunds] = await Promise.all([
      this.prisma.payment.findMany({ where, include: INVOICE_OF }),
      this.prisma.refund.findMany({ where, include: INVOICE_OF }),
    ]);
    const movements = [
      ...payments.map(
        ({ id, canceledAt, createdAt, paidAt, status, ...rest }) =>
          toMovement('PAYMENT', id, paidAt ?? createdAt, rest, {
            isCanceled: canceledAt !== null,
            status,
          }),
      ),
      ...refunds.map(({ id, canceledAt, onlineStatus, refundedAt, ...rest }) =>
        toMovement('REFUND', id, refundedAt, rest, {
          isCanceled: canceledAt !== null,
          status: onlineStatus === 'PENDING' ? 'PENDING' : 'SUCCESS',
        }),
      ),
    ].sort(
      (a, b) =>
        b.date.getTime() - a.date.getTime() || b.key.localeCompare(a.key),
    );
    const start = (page - 1) * PORTAL_PAGE_SIZE;

    return paginated(
      movements.slice(start, start + PORTAL_PAGE_SIZE),
      movements.length,
      page,
    );
  }

  /** Not found for the invoice of anybody else. */
  private async find(customerId: number, id: number) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, ...this.ownedBy(customerId) },
      include: { customer: true },
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice with id=${id} not found`);
    }

    return invoice;
  }

  private ownedBy(customerId: number) {
    return { customerId, tenantId: this.tenantContext.getTenantId() };
  }
}

function toInvoice(invoice: Invoice): PortalInvoiceDto {
  const { amountDue, currency, dueAt, id, invoiceNumber, issuedAt, status } =
    invoice;

  return {
    id,
    invoiceNumber,
    status,
    currency,
    amountDue,
    remainingAmount:
      status === InvoiceStatus.VOID ? 0 : Math.max(remainingAmount(invoice), 0),
    issuedAt,
    dueAt,
  };
}

function toMovement(
  kind: PortalMovementDto['kind'],
  id: number,
  date: Date,
  {
    amount,
    currency,
    invoice,
  }: {
    amount: number;
    currency: string;
    invoice: { id: number; invoiceNumber: string };
  },
  { isCanceled, status }: { isCanceled: boolean; status: MovementStatus },
): PortalMovementDto {
  return {
    key: `${kind}-${id}`,
    kind,
    status: isCanceled ? 'CANCELED' : status,
    date,
    amount,
    currency,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
  };
}

type MovementStatus = PortalMovementDto['status'];

function paginated<T>(data: T[], total: number, page: number): Paginated<T> {
  return {
    data,
    total,
    page,
    pageSize: PORTAL_PAGE_SIZE,
    totalPages: Math.ceil(total / PORTAL_PAGE_SIZE),
  };
}
