import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  OnlinePayment,
  OnlineRefundStatus,
  Prisma,
  Refund,
} from '@prisma/client';
import type Stripe from 'stripe';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { processEach } from '../common/process-each';
import { TenantContext } from '../common/tenant/tenant.context';
import { lockInvoice, settleInvoice } from '../invoices/invoice-settlement';
import { cancelRefund } from '../payments/refund-states';
import { RefundsService } from '../payments/refunds.service';
import { PrismaService } from '../prisma.service';
import { isRefusal, StripeClient } from '../stripe/stripe-client.service';
import { CreateOnlineRefundDto } from './dto/create-online-refund.dto';

const FAILED_REFUND = 'The refund was refused by Stripe';
const LOST_DISPUTE = 'Dispute lost';

/** The money that Stripe gives back, asked here or in the Stripe dashboard. */
@Injectable()
export class OnlineRefundsService {
  private readonly logger = new Logger(OnlineRefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly stripe: StripeClient,
    private readonly refunds: RefundsService,
  ) {}

  /**
   * Written before Stripe is asked: a request sent twice is refused, and an
   * interrupted one is finished by the next job.
   */
  async create(invoiceId: number, dto: CreateOnlineRefundDto): Promise<Refund> {
    const tenantId = this.tenantContext.getTenantId();
    const known = await this.prisma.invoice.count({
      where: { id: invoiceId, tenantId },
    });

    if (known === 0) {
      throw new NotFoundException(`Invoice with id=${invoiceId} not found`);
    }

    const payment = await this.prisma.onlinePayment.findFirst({
      where: {
        paymentId: dto.paymentId,
        invoiceId,
        tenantId,
        status: 'SUCCEEDED',
      },
    });

    if (!payment) {
      throw new BadRequestException(
        'Only a payment made online can be refunded online',
      );
    }

    const refund = await this.refunds.create(invoiceId, {
      ...dto,
      refundedAt: new Date().toISOString(),
      onlineStatus: OnlineRefundStatus.PENDING,
    });

    try {
      await this.send(refund, payment);
    } catch (error: unknown) {
      if (isRefusal(error)) {
        await this.cancel(refund, FAILED_REFUND);
      }

      // The same clear answer as elsewhere.
      await this.stripe.ask('refund', () => Promise.reject(error as Error));
    }

    return this.prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
  }

  /** Finishes the refunds whose request to Stripe was interrupted. */
  async reconcile() {
    const refunds = await this.prisma.refund.findMany({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        onlineStatus: OnlineRefundStatus.PENDING,
        canceledAt: null,
      },
      include: { payment: { include: { onlinePayment: true } } },
      orderBy: { id: 'asc' },
    });
    const result = await processEach(
      refunds,
      'online refund check',
      this.logger,
      async ({ payment, ...refund }) => {
        const online = payment!.onlinePayment!;
        await this.sync(online);
        const current = await this.prisma.refund.findUniqueOrThrow({
          where: { id: refund.id },
        });

        if (!current.stripeRefundId && !current.canceledAt) {
          await this.send(refund, online);
          return true;
        }

        return current.onlineStatus !== OnlineRefundStatus.PENDING;
      },
    );

    return { scanned: refunds.length, ...result };
  }

  /** Copies the refunds that Stripe knows for a payment. */
  async sync(payment: OnlinePayment): Promise<void> {
    if (!payment.paymentIntentId) {
      return;
    }

    const remote = await this.stripe.api.refunds.list(
      { payment_intent: payment.paymentIntentId, limit: 100 },
      { stripeAccount: payment.stripeAccountId },
    );

    if (remote.data.length > 0 && payment.paymentId === null) {
      throw new Error('A refund came before its payment');
    }

    for (const refund of remote.data) {
      await this.apply(payment, refund);
    }
  }

  /** The money taken back by the bank of the customer. */
  async recordLostDispute(
    tx: Prisma.TransactionClient,
    payment: { id: number; invoiceId: number; tenantId: number },
    amount: number,
  ): Promise<number | null> {
    const invoice = await lockInvoice(tx, payment.tenantId, payment.invoiceId);
    // A payment can be both refunded and contested: only once in the books.
    const taken = Math.min(amount, invoice.amountPaid);

    if (taken <= 0) {
      return null;
    }

    const refund = await this.record(tx, invoice, {
      paymentId: payment.id,
      amount: taken,
      reason: LOST_DISPUTE,
      refundedAt: new Date(),
      onlineStatus: OnlineRefundStatus.SUCCEEDED,
    });

    return refund.id;
  }

  async cancel(refund: Refund, reason: string): Promise<void> {
    await this.prisma.$transaction((tx) =>
      cancelRefund(tx, this.auditLogs, refund, reason),
    );
  }

  private async send(refund: Refund, payment: OnlinePayment): Promise<void> {
    const remote = await this.stripe.api.refunds.create(
      {
        payment_intent: payment.paymentIntentId!,
        amount: refund.amount,
        metadata: { reference: referenceOf(refund, payment) },
      },
      {
        stripeAccount: payment.stripeAccountId,
        idempotencyKey: `refund-${referenceOf(refund, payment)}`,
      },
    );
    await this.apply(payment, remote);
  }

  private async apply(
    payment: OnlinePayment,
    remote: Stripe.Refund,
  ): Promise<void> {
    const hasFailed =
      remote.status === 'failed' || remote.status === 'canceled';
    const isConfirmed = remote.status === 'succeeded';
    await this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(
        tx,
        payment.tenantId,
        payment.invoiceId,
      );
      const known = await this.findRecorded(tx, payment, remote);

      if (known) {
        await this.update(tx, known, remote, isConfirmed);

        if (hasFailed) {
          await cancelRefund(tx, this.auditLogs, known, FAILED_REFUND);
        }
      } else if (!hasFailed) {
        // Made in the Stripe dashboard: the books say it, even without a credit
        // note. The invoice is then due again.
        await this.record(tx, invoice, {
          paymentId: payment.paymentId!,
          stripeRefundId: remote.id,
          amount: remote.amount,
          reason: 'Refunded in Stripe',
          refundedAt: new Date(remote.created * 1000),
          onlineStatus: isConfirmed
            ? OnlineRefundStatus.SUCCEEDED
            : OnlineRefundStatus.PENDING,
        });
      }
    });
  }

  /**
   * A confirmation is never taken back: an answer of Stripe can arrive after a
   * more recent one, and a later failure has its own line in the books.
   */
  private async update(
    tx: Prisma.TransactionClient,
    { canceledAt, id, onlineStatus, stripeRefundId }: Refund,
    remote: Stripe.Refund,
    isConfirmed: boolean,
  ): Promise<void> {
    const isNews =
      isConfirmed &&
      onlineStatus === OnlineRefundStatus.PENDING &&
      canceledAt === null;

    await tx.refund.update({
      where: { id },
      data: {
        stripeRefundId: remote.id,
        ...(isNews && {
          onlineStatus: OnlineRefundStatus.SUCCEEDED,
          // Stripe does not date the confirmation. It is the day it is learned,
          // unless nothing was known of this refund: then the day it was made.
          refundedAt: stripeRefundId
            ? new Date()
            : new Date(remote.created * 1000),
        }),
      },
    });
  }

  private async findRecorded(
    tx: Prisma.TransactionClient,
    payment: OnlinePayment,
    remote: Stripe.Refund,
  ): Promise<Refund | null> {
    const refunds = await tx.refund.findMany({
      where: {
        tenantId: payment.tenantId,
        paymentId: payment.paymentId,
        onlineStatus: { not: null },
      },
    });

    return (
      refunds.find(({ stripeRefundId }) => stripeRefundId === remote.id) ??
      refunds.find(
        (refund) =>
          refund.stripeRefundId === null &&
          remote.metadata?.reference === referenceOf(refund, payment),
      ) ??
      null
    );
  }

  private async record(
    tx: Prisma.TransactionClient,
    invoice: Awaited<ReturnType<typeof lockInvoice>>,
    data: Omit<
      Prisma.RefundUncheckedCreateInput,
      'tenantId' | 'invoiceId' | 'currency'
    > & { refundedAt: Date },
  ): Promise<Refund> {
    const refund = await tx.refund.create({
      data: {
        ...data,
        tenantId: invoice.tenantId,
        invoiceId: invoice.id,
        currency: invoice.currency,
      },
    });
    await settleInvoice(tx, invoice, { paid: -data.amount }, data.refundedAt);
    await this.auditLogs.recordIn(tx, [
      {
        action: AuditLogAction.RefundCreated,
        entityType: AuditLogEntityType.Refund,
        entityId: refund.id,
        metadata: {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          paymentId: refund.paymentId,
          amount: refund.amount,
          currency: refund.currency,
          reason: refund.reason,
        },
      },
    ]);

    return refund;
  }
}

function referenceOf(refund: Refund, payment: OnlinePayment): string {
  return `${payment.reference}:${refund.id}`;
}
