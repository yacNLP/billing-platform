import { Injectable, Logger } from '@nestjs/common';
import {
  OnlinePayment,
  OnlinePaymentOrigin,
  OnlinePaymentStatus,
  PaymentStatus,
  Prisma,
} from '@prisma/client';
import type Stripe from 'stripe';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { errorMessage } from '../common/error.util';
import { TenantContext } from '../common/tenant/tenant.context';
import { areEmailsEnabled } from '../config/env';
import { EmailOutboxService } from '../email/email-outbox.service';
import { InvoiceEmailService } from '../invoices/invoice-email.service';
import { lockInvoice, remainingAmount } from '../invoices/invoice-settlement';
import { recordPayment } from '../payments/record-payment';
import { PrismaService } from '../prisma.service';
import { StripeClient } from '../stripe/stripe-client.service';
import { SubscriptionRecoveryService } from '../subscriptions/subscription-recovery.service';
import { failureCodeOf } from './online-payment-errors';
import { describeMethod, isReusable } from './payment-method';
import { expanded, idOf } from './stripe-types';

const FINISHED: OnlinePaymentStatus[] = [
  OnlinePaymentStatus.SUCCEEDED,
  OnlinePaymentStatus.FAILED,
];

/**
 * Brings an attempt to the state that Stripe gives now. Events come twice, late
 * or in the wrong order: they only say when to look, never what happened.
 */
@Injectable()
export class PaymentSyncService {
  private readonly logger = new Logger(PaymentSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly stripe: StripeClient,
    private readonly subscriptionRecovery: SubscriptionRecoveryService,
    private readonly invoiceEmails: InvoiceEmailService,
    private readonly outbox: EmailOutboxService,
  ) {}

  async sync(attempt: OnlinePayment): Promise<OnlinePayment> {
    // The money of a canceled attempt can still arrive: only these are final.
    if (FINISHED.includes(attempt.status)) {
      return attempt;
    }

    const session = attempt.checkoutSessionId
      ? await this.stripe.api.checkout.sessions.retrieve(
          attempt.checkoutSessionId,
          {},
          { stripeAccount: attempt.stripeAccountId },
        )
      : null;
    const intentId = attempt.paymentIntentId ?? idOf(session?.payment_intent);

    if (!intentId) {
      return session?.status === 'expired'
        ? this.move(attempt, { status: OnlinePaymentStatus.CANCELED })
        : attempt;
    }

    const intent = await this.stripe.api.paymentIntents.retrieve(
      intentId,
      { expand: ['latest_charge.balance_transaction', 'payment_method'] },
      { stripeAccount: attempt.stripeAccountId },
    );

    return this.apply(attempt, intent, session);
  }

  private async apply(
    attempt: OnlinePayment,
    intent: Stripe.PaymentIntent,
    session: Stripe.Checkout.Session | null,
  ): Promise<OnlinePayment> {
    const known = {
      paymentIntentId: intent.id,
      paymentMethodType: expanded(intent.payment_method)?.type,
    };

    switch (intent.status) {
      case 'succeeded':
        return this.succeed(attempt, intent, known);
      case 'processing':
        await this.saveMethod(attempt, intent);
        return this.move(attempt, {
          ...known,
          status: OnlinePaymentStatus.PROCESSING,
        });
      case 'canceled':
        return this.move(attempt, {
          ...known,
          status: OnlinePaymentStatus.CANCELED,
        });
      default: {
        // On its page, the customer can still try another card.
        const canGoOn =
          attempt.origin === OnlinePaymentOrigin.PAGE &&
          session?.status === 'open';

        if (canGoOn) {
          return this.move(attempt, known);
        }

        // They left without paying, even if a card was refused before.
        return session?.status === 'expired'
          ? this.move(attempt, {
              ...known,
              status: OnlinePaymentStatus.CANCELED,
            })
          : this.fail(attempt, intent, known);
      }
    }
  }

  private async succeed(
    attempt: OnlinePayment,
    intent: Stripe.PaymentIntent,
    known: Prisma.OnlinePaymentUncheckedUpdateInput,
  ): Promise<OnlinePayment> {
    const { tenantId } = attempt;
    const charge = expanded(intent.latest_charge);
    const balance = expanded(charge?.balance_transaction);
    const paidAt = new Date((charge?.created ?? intent.created) * 1000);

    if (intent.currency.toUpperCase() !== attempt.currency) {
      throw new Error(`currency mismatch online payment id=${attempt.id}`);
    }

    await this.saveMethod(attempt, intent);
    const { updated, subscriptionId } = await this.prisma.$transaction(
      async (tx) => {
        const invoice = await lockInvoice(tx, tenantId, attempt.invoiceId);
        const current = await tx.onlinePayment.findUniqueOrThrow({
          where: { id: attempt.id },
        });

        // The same event, processed at the same time.
        if (current.status === OnlinePaymentStatus.SUCCEEDED) {
          return { updated: current, subscriptionId: null };
        }

        const recorded = await recordPayment(tx, invoice, {
          amount: intent.amount_received,
          paidAt,
          provider: 'stripe',
          providerReference: intent.id,
        });
        const updated = await tx.onlinePayment.update({
          where: { id: attempt.id },
          data: {
            ...known,
            status: OnlinePaymentStatus.SUCCEEDED,
            paymentId: recorded.payment.id,
            amount: intent.amount_received,
            failureCode: null,
            failureMessage: null,
            feeAmount:
              balance?.currency === intent.currency ? balance.fee : null,
          },
        });
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.PaymentCreated,
            entityType: AuditLogEntityType.Payment,
            entityId: recorded.payment.id,
            metadata: {
              invoiceId: invoice.id,
              invoiceNumber: invoice.invoiceNumber,
              status: PaymentStatus.SUCCESS,
              amount: recorded.payment.amount,
              currency: invoice.currency,
              provider: 'stripe',
              origin: attempt.origin,
              remainingAfter: remainingAmount(recorded.invoice),
            },
          },
        ]);

        return { updated, subscriptionId: invoice.subscriptionId };
      },
    );

    if (subscriptionId !== null) {
      await this.subscriptionRecovery.recoverIfSettled(subscriptionId);
    }

    return updated;
  }

  /** The end of an attempt: nothing can be collected with it any more. */
  private async fail(
    attempt: OnlinePayment,
    intent: Stripe.PaymentIntent,
    known: Prisma.OnlinePaymentUncheckedUpdateInput,
  ): Promise<OnlinePayment> {
    // First at Stripe, so that a late confirmation cannot collect it.
    const canceled = await this.stripe.api.paymentIntents
      .cancel(intent.id, {}, { stripeAccount: attempt.stripeAccountId })
      .catch((error: unknown) => {
        this.logger.warn(
          `payment not canceled id=${attempt.id}: ${errorMessage(error)}`,
        );
        return null;
      });

    if (!canceled) {
      throw new Error(`online payment id=${attempt.id} is still changing`);
    }

    const error = intent.last_payment_error;
    const failureCode =
      intent.status === 'requires_action'
        ? 'authentication_required'
        : failureCodeOf(error);
    const failureMessage = error?.message ?? null;

    const { count, updated } = await this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(
        tx,
        attempt.tenantId,
        attempt.invoiceId,
      );
      const { count } = await tx.onlinePayment.updateMany({
        where: { id: attempt.id, status: { notIn: FINISHED } },
        data: {
          ...known,
          status: OnlinePaymentStatus.FAILED,
          failureCode,
          failureMessage,
        },
      });

      if (count > 0) {
        const payment = await tx.payment.create({
          data: {
            tenantId: attempt.tenantId,
            invoiceId: attempt.invoiceId,
            status: PaymentStatus.FAILED,
            amount: attempt.amount,
            currency: attempt.currency,
            failureReason: failureMessage ?? failureCode,
            provider: 'stripe',
            providerReference: intent.id,
          },
        });
        await tx.onlinePayment.update({
          where: { id: attempt.id },
          data: { paymentId: payment.id },
        });
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.PaymentCreated,
            entityType: AuditLogEntityType.Payment,
            entityId: payment.id,
            metadata: {
              invoiceId: invoice.id,
              invoiceNumber: invoice.invoiceNumber,
              status: PaymentStatus.FAILED,
              amount: attempt.amount,
              currency: attempt.currency,
              provider: 'stripe',
              origin: attempt.origin,
              failureCode,
            },
          },
        ]);
      }

      return {
        count,
        updated: await tx.onlinePayment.findUniqueOrThrow({
          where: { id: attempt.id },
        }),
      };
    });

    if (count > 0) {
      await this.notifyFailure(attempt.invoiceId);
    }

    return updated;
  }

  /** Never throws: the action center shows the failed payment in any case. */
  private async notifyFailure(invoiceId: number): Promise<void> {
    if (!areEmailsEnabled()) {
      return;
    }

    try {
      const invoice = await this.prisma.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
        include: { customer: { select: { email: true, locale: true } } },
      });
      this.outbox.deliverSoon(
        await this.invoiceEmails.queue(invoice, { isPaymentFailure: true }),
      );
    } catch (error: unknown) {
      this.logger.error(`failure not notified: ${errorMessage(error)}`);
    }
  }

  /** Never goes back from a final state that another event wrote meanwhile. */
  private async move(
    attempt: OnlinePayment,
    data: Prisma.OnlinePaymentUncheckedUpdateManyInput,
  ): Promise<OnlinePayment> {
    await this.prisma.onlinePayment.updateMany({
      where: {
        id: attempt.id,
        tenantId: this.tenantContext.getTenantId(),
        status: { notIn: FINISHED },
      },
      data,
    });

    return this.prisma.onlinePayment.findUniqueOrThrow({
      where: { id: attempt.id },
    });
  }

  /** The customer agreed on the page: this method is charged from now on. */
  private async saveMethod(
    attempt: OnlinePayment,
    intent: Stripe.PaymentIntent,
  ): Promise<void> {
    const method = expanded(intent.payment_method);

    if (!attempt.savesMethod || !method || !isReusable(method)) {
      return;
    }

    const { tenantId } = attempt;
    const { customerId } = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: attempt.invoiceId },
      select: { customerId: true },
    });
    await this.prisma.$transaction(async (tx) => {
      // An event received again must not undo a later choice of the customer.
      const { count } = await tx.onlinePayment.updateMany({
        where: { id: attempt.id, savesMethod: true },
        data: { savesMethod: false },
      });

      if (count === 0) {
        return;
      }

      await tx.stripeCustomer.update({
        where: { customerId, tenantId },
        data: {
          paymentMethodId: method.id,
          paymentMethodType: method.type,
          paymentMethodLabel: describeMethod(method),
          autoPaySince: new Date(),
        },
      });
      await this.auditLogs.recordIn(tx, [
        {
          action: AuditLogAction.AutoPayAccepted,
          entityType: AuditLogEntityType.Customer,
          entityId: customerId,
          metadata: { method: method.type },
        },
      ]);
    });
  }
}
