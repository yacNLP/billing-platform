import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PaymentStatus, Prisma, Refund } from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { TenantContext } from '../common/tenant/tenant.context';
import {
  assertRemainingAfter,
  lockInvoice,
  remainingAmount,
  settleInvoice,
} from '../invoices/invoice-settlement';
import { PrismaService } from '../prisma.service';
import { CancelMoneyDto } from './dto/cancel-money.dto';
import { CreateRefundDto } from './dto/create-refund.dto';

/**
 * Records the money given back to a customer. Only what they paid in excess can
 * be: to refund an invoice, credit it first, so that the books explain why.
 */
@Injectable()
export class RefundsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
  ) {}

  async create(
    invoiceId: number,
    dto: CreateRefundDto & Pick<Partial<Refund>, 'onlineStatus'>,
  ): Promise<Refund> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, tenantId, invoiceId);
      const excess = -remainingAmount(invoice);

      if (dto.amount > excess) {
        throw new ConflictException(
          excess > 0
            ? 'A refund cannot exceed what the customer paid in excess'
            : 'Nothing is to be refunded: create a credit note first',
        );
      }

      assertRemainingAfter(invoice, { paid: -dto.amount }, dto.remainingAfter);

      if (dto.paymentId) {
        await this.assertRefundable(tx, invoiceId, dto.paymentId, dto.amount);
      }

      const refundedAt = new Date(dto.refundedAt);
      const refund = await tx.refund.create({
        data: {
          tenantId,
          invoiceId,
          paymentId: dto.paymentId,
          amount: dto.amount,
          currency: invoice.currency,
          reason: dto.reason,
          reference: dto.reference,
          onlineStatus: dto.onlineStatus,
          refundedAt,
        },
      });
      await settleInvoice(tx, invoice, { paid: -dto.amount }, refundedAt);
      await this.record(tx, AuditLogAction.RefundCreated, refund, {
        invoiceNumber: invoice.invoiceNumber,
        reason: dto.reason,
      });

      return refund;
    });
  }

  async cancel(
    invoiceId: number,
    refundId: number,
    { reason }: CancelMoneyDto,
  ): Promise<Refund> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, tenantId, invoiceId);
      const canceledAt = new Date();
      const { count } = await tx.refund.updateMany({
        where: {
          id: refundId,
          tenantId,
          invoiceId,
          canceledAt: null,
          onlineStatus: null,
        },
        data: { canceledAt, cancelReason: reason },
      });

      if (count === 0) {
        throw new ConflictException(
          'This invoice has no such refund, it was made online, or it is already canceled',
        );
      }

      const refund = await tx.refund.findUniqueOrThrow({
        where: { id: refundId },
      });
      await settleInvoice(tx, invoice, { paid: refund.amount }, canceledAt);
      await this.record(tx, AuditLogAction.RefundCanceled, refund, {
        invoiceNumber: invoice.invoiceNumber,
        reason,
      });

      return refund;
    });
  }

  private async assertRefundable(
    tx: Prisma.TransactionClient,
    invoiceId: number,
    paymentId: number,
    amount: number,
  ): Promise<void> {
    const payment = await tx.payment.findFirst({
      where: {
        id: paymentId,
        tenantId: this.tenantContext.getTenantId(),
        invoiceId,
        status: PaymentStatus.SUCCESS,
        canceledAt: null,
      },
      include: { refunds: { where: { canceledAt: null } } },
    });

    if (!payment) {
      throw new BadRequestException('Invalid paymentId');
    }

    const refunded = payment.refunds.reduce((sum, r) => sum + r.amount, 0);

    if (amount > payment.amount - refunded) {
      throw new ConflictException(
        'A refund cannot exceed what is left of the payment',
      );
    }
  }

  private record(
    tx: Prisma.TransactionClient,
    action: AuditLogAction,
    refund: Refund,
    details: { invoiceNumber: string; reason: string },
  ): Promise<void> {
    return this.auditLogs.recordIn(tx, [
      {
        action,
        entityType: AuditLogEntityType.Refund,
        entityId: refund.id,
        metadata: {
          ...details,
          invoiceId: refund.invoiceId,
          paymentId: refund.paymentId,
          amount: refund.amount,
          currency: refund.currency,
        },
      },
    ]);
  }
}
