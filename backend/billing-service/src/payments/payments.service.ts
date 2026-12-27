import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  Invoice,
  InvoiceStatus,
  Payment,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { Paginated } from '../common/dto/paginated.type';
import { CUSTOMER_SUMMARY, customerMatches } from '../common/linked-entities';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { SubscriptionRecoveryService } from '../subscriptions/subscription-recovery.service';
import {
  assertRemainingAfter,
  lockInvoice,
  remainingAmount,
  settleInvoice,
} from '../invoices/invoice-settlement';
import { CancelMoneyDto } from './dto/cancel-money.dto';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { PaymentsQueryDto } from './dto/payments-query.dto';
import { recordPayment } from './record-payment';

const PAYMENT_LINKS = {
  invoice: {
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      customer: CUSTOMER_SUMMARY,
    },
  },
} satisfies Prisma.PaymentInclude;

export type PaymentView = Prisma.PaymentGetPayload<{
  include: typeof PAYMENT_LINKS;
}>;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly subscriptionRecovery: SubscriptionRecoveryService,
  ) {}

  async create(dto: CreatePaymentDto): Promise<Payment> {
    const tenantId = this.tenantContext.getTenantId();

    this.logger.debug(
      `create payment tenantId=${tenantId} invoiceId=${dto.invoiceId} status=${dto.status}`,
    );

    const { payment, invoice } = await this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, tenantId, dto.invoiceId);
      this.assertPayable(invoice, dto);

      const recorded =
        dto.status === PaymentStatus.SUCCESS
          ? await recordPayment(tx, invoice, {
              amount: dto.amount,
              paidAt: new Date(dto.paidAt!),
              provider: dto.provider,
              providerReference: dto.providerReference,
            })
          : {
              invoice,
              payment: await tx.payment.create({
                data: {
                  tenantId,
                  invoiceId: invoice.id,
                  status: dto.status,
                  amount: dto.amount,
                  currency: dto.currency,
                  failureReason: dto.failureReason,
                  provider: dto.provider,
                  providerReference: dto.providerReference,
                },
              }),
            };
      const { payment } = recorded;
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.PaymentCreated,
          entityType: AuditLogEntityType.Payment,
          entityId: payment.id,
          metadata: {
            invoiceId: payment.invoiceId,
            invoiceNumber: invoice.invoiceNumber,
            status: payment.status,
            amount: payment.amount,
            currency: payment.currency,
            provider: payment.provider,
            remainingAfter: remainingAmount(recorded.invoice),
          },
        },
      ]);

      return recorded;
    });

    this.logger.log(
      `created payment id=${payment.id} status=${payment.status} invoiceId=${invoice.id} tenantId=${tenantId}`,
    );

    if (payment.status === PaymentStatus.SUCCESS) {
      await this.subscriptionRecovery.recoverIfSettled(invoice.subscriptionId);
    }

    return payment;
  }

  /**
   * For a payment recorded by mistake, or returned by the bank: the invoice is
   * due again. The payment stays visible. To correct one, cancel it and record
   * the right one.
   */
  async cancel(id: number, { reason }: CancelMoneyDto): Promise<Payment> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      const { invoiceId } = await this.findOne(id, tx);
      const invoice = await lockInvoice(tx, tenantId, invoiceId);
      const { count } = await tx.payment.updateMany({
        where: {
          id,
          tenantId,
          status: PaymentStatus.SUCCESS,
          canceledAt: null,
        },
        data: { canceledAt: new Date(), cancelReason: reason },
      });

      if (count === 0) {
        throw new ConflictException(
          'Only a successful payment that is not canceled yet can be canceled',
        );
      }

      const refunds = await tx.refund.count({
        where: { tenantId, paymentId: id, canceledAt: null },
      });

      if (refunds > 0) {
        throw new ConflictException(
          'This money was already given back: cancel the refund first',
        );
      }

      const payment = await tx.payment.findUniqueOrThrow({ where: { id } });
      const updated = await settleInvoice(
        tx,
        invoice,
        { paid: -payment.amount },
        new Date(),
      );
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.PaymentCanceled,
          entityType: AuditLogEntityType.Payment,
          entityId: id,
          metadata: {
            invoiceId,
            invoiceNumber: invoice.invoiceNumber,
            statusBefore: invoice.status,
            statusAfter: updated.status,
            amount: payment.amount,
            currency: payment.currency,
            remainingAfter: remainingAmount(updated),
            reason,
          },
        },
      ]);

      return payment;
    });
  }

  private assertPayable(invoice: Invoice, dto: CreatePaymentDto): void {
    if (invoice.status === InvoiceStatus.VOID) {
      throw new BadRequestException(
        'Cannot create a payment for a void invoice',
      );
    }

    // Unless it is an overpayment that the caller states.
    if (
      invoice.status === InvoiceStatus.PAID &&
      (dto.remainingAfter === undefined || dto.status !== PaymentStatus.SUCCESS)
    ) {
      throw new BadRequestException(
        'Cannot create a payment for an already paid invoice',
      );
    }

    if (dto.currency !== invoice.currency) {
      throw new BadRequestException(
        'Payment currency must match invoice currency',
      );
    }

    if (dto.status === PaymentStatus.SUCCESS) {
      assertRemainingAfter(invoice, { paid: dto.amount }, dto.remainingAfter);
    } else if (dto.amount > remainingAmount(invoice)) {
      throw new BadRequestException(
        'A failed payment cannot exceed what remains due',
      );
    }
  }

  async findAll(query: PaymentsQueryDto): Promise<Paginated<PaymentView>> {
    const tenantId = this.tenantContext.getTenantId();
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const skip = (page - 1) * pageSize;

    this.logger.debug(
      `list payments tenantId=${tenantId} status=${query.status ?? ''} invoiceId=${query.invoiceId ?? ''} customerId=${query.customerId ?? ''} page=${page} pageSize=${pageSize}`,
    );

    const where: Prisma.PaymentWhereInput = {
      tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.invoiceId ? { invoiceId: query.invoiceId } : {}),
      ...(query.customerId
        ? {
            invoice: {
              customerId: query.customerId,
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              {
                providerReference: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
              {
                invoice: {
                  invoiceNumber: {
                    contains: query.search,
                    mode: 'insensitive',
                  },
                },
              },
              { invoice: { customer: customerMatches(query.search) } },
            ],
          }
        : {}),
    };

    const [total, data] = await this.prisma.$transaction([
      this.prisma.payment.count({ where }),
      this.prisma.payment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: pageSize,
        include: PAYMENT_LINKS,
      }),
    ]);

    const totalPages = Math.ceil(total / pageSize);

    return {
      data,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  async findOne(
    id: number,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<PaymentView> {
    const tenantId = this.tenantContext.getTenantId();

    this.logger.debug(`get payment id=${id} tenantId=${tenantId}`);

    const payment = await client.payment.findFirst({
      where: {
        id,
        tenantId,
      },
      include: PAYMENT_LINKS,
    });

    if (!payment) {
      throw new NotFoundException(`Payment with id=${id} not found`);
    }

    return payment;
  }
}
