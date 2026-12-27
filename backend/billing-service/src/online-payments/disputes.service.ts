import { Injectable } from '@nestjs/common';
import { OnlinePayment, PaymentDispute } from '@prisma/client';
import type Stripe from 'stripe';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { lockTenant } from '../common/tenant/lock-tenant';
import { PrismaService } from '../prisma.service';
import { StripeClient } from '../stripe/stripe-client.service';
import { OnlineRefundsService } from './online-refunds.service';

const LOST = 'lost';
const CLOSED = [LOST, 'won', 'warning_closed', 'prevented'];

/**
 * Follows the payments that a customer contests. The company answers in Stripe,
 * with its evidence. A lost dispute takes the money back, so the invoice is due
 * again.
 */
@Injectable()
export class DisputesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    private readonly stripe: StripeClient,
    private readonly onlineRefunds: OnlineRefundsService,
  ) {}

  async sync(payment: OnlinePayment, stripeDisputeId: string): Promise<void> {
    const remote = await this.stripe.api.disputes.retrieve(
      stripeDisputeId,
      {},
      { stripeAccount: payment.stripeAccountId },
    );
    const { tenantId, invoiceId, paymentId } = payment;

    if (paymentId === null) {
      throw new Error('A dispute came before its payment');
    }

    const reversed = await this.prisma.$transaction(async (tx) => {
      await lockTenant(tx, tenantId);
      const previous = await tx.paymentDispute.findUnique({
        where: { stripeDisputeId },
      });
      const state = {
        status: remote.status,
        reason: remote.reason,
        amount: remote.amount,
        respondBy: respondBy(remote),
      };
      const dispute = await tx.paymentDispute.upsert({
        where: { stripeDisputeId },
        create: {
          ...state,
          tenantId,
          paymentId,
          stripeDisputeId,
          currency: remote.currency.toUpperCase(),
          openedAt: new Date(remote.created * 1000),
        },
        update: state,
      });
      await this.auditLogs.recordIn(tx, auditEntries(previous, dispute));

      if (dispute.status === LOST && dispute.refundId === null) {
        await tx.paymentDispute.update({
          where: { id: dispute.id },
          data: {
            refundId: await this.onlineRefunds.recordLostDispute(
              tx,
              { id: paymentId, invoiceId, tenantId },
              dispute.amount,
            ),
          },
        });
      }

      return dispute.status !== LOST && dispute.refundId !== null
        ? tx.refund.findUnique({ where: { id: dispute.refundId } })
        : null;
    });

    if (reversed) {
      await this.onlineRefunds.cancel(reversed, 'Dispute won in the end');
      await this.prisma.paymentDispute.update({
        where: { stripeDisputeId },
        data: { refundId: null },
      });
    }
  }
}

function auditEntries(
  previous: PaymentDispute | null,
  dispute: PaymentDispute,
) {
  const isClosed = CLOSED.includes(dispute.status);
  const wasClosed = previous !== null && CLOSED.includes(previous.status);
  const entry = {
    entityType: AuditLogEntityType.Payment,
    entityId: dispute.paymentId,
    metadata: {
      amount: dispute.amount,
      currency: dispute.currency,
      reason: dispute.reason,
      status: dispute.status,
    },
  };

  return [
    ...(previous ? [] : [{ ...entry, action: AuditLogAction.DisputeOpened }]),
    ...(isClosed && !wasClosed
      ? [{ ...entry, action: AuditLogAction.DisputeClosed }]
      : []),
  ];
}

function respondBy({ evidence_details }: Stripe.Dispute): Date | null {
  return evidence_details?.due_by
    ? new Date(evidence_details.due_by * 1000)
    : null;
}
