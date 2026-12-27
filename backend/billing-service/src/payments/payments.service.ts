import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InvoiceStatus, Payment, PaymentStatus, Prisma } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { Paginated } from '../common/dto/paginated.type';
import { CUSTOMER_SUMMARY, customerMatches } from '../common/linked-entities';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { SubscriptionRecoveryService } from '../subscriptions/subscription-recovery.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { PaymentsQueryDto } from './dto/payments-query.dto';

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

    const invoice = await this.prisma.invoice.findFirst({
      where: {
        id: dto.invoiceId,
        tenantId,
      },
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice with id=${dto.invoiceId} not found`);
    }

    if (invoice.status === InvoiceStatus.VOID) {
      throw new BadRequestException(
        'Cannot create a payment for a void invoice',
      );
    }

    if (invoice.status === InvoiceStatus.PAID) {
      throw new BadRequestException(
        'Cannot create a payment for an already paid invoice',
      );
    }

    if (dto.amount !== invoice.amountDue) {
      throw new BadRequestException(
        'Payment amount must equal invoice amount due',
      );
    }

    if (dto.currency !== invoice.currency) {
      throw new BadRequestException(
        'Payment currency must match invoice currency',
      );
    }

    if (dto.status === PaymentStatus.SUCCESS) {
      const paidAt = new Date(dto.paidAt!);

      const payment = await this.prisma.$transaction(async (tx) => {
        // Settle the invoice first, and only while it is still payable: of two
        // concurrent payments, the second one matches no row.
        const settled = await tx.invoice.updateMany({
          where: {
            id: invoice.id,
            tenantId,
            status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE] },
          },
          data: {
            status: InvoiceStatus.PAID,
            amountPaid: invoice.amountDue,
            paidAt,
          },
        });

        if (settled.count === 0) {
          throw new ConflictException(
            'Invoice was updated by another operation. Reload it and try again.',
          );
        }

        const payment = await tx.payment.create({
          data: {
            tenantId,
            invoiceId: invoice.id,
            status: dto.status,
            amount: dto.amount,
            currency: dto.currency,
            paidAt,
            provider: dto.provider,
            providerReference: dto.providerReference,
          },
        });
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
            },
          },
        ]);

        return payment;
      });

      this.logger.log(
        `created successful payment id=${payment.id} invoiceId=${invoice.id} tenantId=${tenantId}`,
      );

      await this.subscriptionRecovery.recoverIfSettled(invoice.subscriptionId);

      return payment;
    }

    const payment = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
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
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.PaymentCreated,
          entityType: AuditLogEntityType.Payment,
          entityId: payment.id,
          metadata: {
            invoiceId: payment.invoiceId,
            status: payment.status,
            amount: payment.amount,
            currency: payment.currency,
            provider: payment.provider,
          },
        },
      ]);

      return payment;
    });

    this.logger.log(
      `created failed payment id=${payment.id} invoiceId=${invoice.id} tenantId=${tenantId}`,
    );

    return payment;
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

  async findOne(id: number): Promise<PaymentView> {
    const tenantId = this.tenantContext.getTenantId();

    this.logger.debug(`get payment id=${id} tenantId=${tenantId}`);

    const payment = await this.prisma.payment.findFirst({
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
