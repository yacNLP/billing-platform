import { Injectable } from '@nestjs/common';
import { OnlinePayment, StripeAccount } from '@prisma/client';
import type Stripe from 'stripe';
import { TenantWork } from '../common/tenant/tenant-work';
import { PrismaService } from '../prisma.service';
import { StripeAccountService } from '../stripe/stripe-account.service';
import { StripeEventJournal } from '../stripe/stripe-event-journal.service';
import { StripeClient } from '../stripe/stripe-client.service';
import { DisputesService } from './disputes.service';
import { OnlineRefundsService } from './online-refunds.service';
import { PaymentMethodSetupsService } from './payment-method-setups.service';
import { PaymentSyncService } from './payment-sync.service';
import { idOf } from './stripe-types';

/** Handles what Stripe tells about the accounts of the companies. */
@Injectable()
export class StripeEventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeClient,
    private readonly tenantWork: TenantWork,
    private readonly journal: StripeEventJournal,
  ) {}

  receive(event: Stripe.Event): Promise<void> {
    return this.journal.once(event, async () => {
      const account = event.account
        ? await this.prisma.stripeAccount.findUnique({
            where: { stripeAccountId: event.account },
          })
        : null;

      // The accounts of another environment that shares the key, or test events
      // sent to a live endpoint.
      if (account && event.livemode === account.isLive) {
        await this.handle(event, account);
      }
    });
  }

  private async handle(
    event: Stripe.Event,
    account: StripeAccount,
  ): Promise<void> {
    const { tenantId, stripeAccountId } = account;

    switch (event.type) {
      case 'account.updated': {
        const accounts = await this.tenantWork.resolve(
          StripeAccountService,
          tenantId,
        );
        await accounts.save(
          await this.stripe.api.accounts.retrieve(stripeAccountId),
        );
        return;
      }
      case 'account.application.deauthorized':
        await (
          await this.tenantWork.resolve(StripeAccountService, tenantId)
        ).revoke();
        return;
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
      case 'checkout.session.async_payment_failed':
      case 'checkout.session.expired': {
        const { client_reference_id, mode } = event.data.object;

        if (mode === 'setup') {
          await this.syncMethodSetup(account, client_reference_id);
          return;
        }

        await this.syncPayment(
          await this.findByReference(account, client_reference_id),
        );
        return;
      }
      case 'setup_intent.succeeded':
        await this.syncMethodSetup(
          account,
          event.data.object.metadata?.reference,
        );
        return;
      case 'payment_intent.succeeded':
      case 'payment_intent.processing':
      case 'payment_intent.payment_failed':
      case 'payment_intent.canceled': {
        const { id, metadata } = event.data.object;
        const payment = await this.findByReference(account, metadata.reference);
        await this.syncPayment(payment && { ...payment, paymentIntentId: id });
        return;
      }
      case 'charge.refunded':
      case 'refund.created':
      case 'refund.updated':
      case 'refund.failed': {
        const payment = await this.findByIntent(
          account,
          event.data.object.payment_intent,
        );

        if (payment) {
          await (
            await this.tenantWork.resolve(OnlineRefundsService, tenantId)
          ).sync(await this.syncPayment(payment));
        }

        return;
      }
      case 'charge.dispute.created':
      case 'charge.dispute.updated':
      case 'charge.dispute.closed':
      case 'charge.dispute.funds_reinstated':
      case 'charge.dispute.funds_withdrawn': {
        const { id, payment_intent } = event.data.object;
        const payment = await this.findByIntent(account, payment_intent);

        if (payment) {
          await (
            await this.tenantWork.resolve(DisputesService, tenantId)
          ).sync(await this.syncPayment(payment), id);
        }

        return;
      }
      default:
    }
  }

  private async syncMethodSetup(
    { stripeAccountId, tenantId }: StripeAccount,
    reference: string | null | undefined,
  ): Promise<void> {
    const setup = reference
      ? await this.prisma.paymentMethodSetup.findFirst({
          where: { reference, stripeAccountId, tenantId },
        })
      : null;

    if (setup) {
      await (
        await this.tenantWork.resolve(PaymentMethodSetupsService, tenantId)
      ).sync(setup);
    }
  }

  private async syncPayment(payment: OnlinePayment): Promise<OnlinePayment>;
  private async syncPayment(
    payment: OnlinePayment | null,
  ): Promise<OnlinePayment | null>;
  private async syncPayment(payment: OnlinePayment | null) {
    return (
      payment &&
      (
        await this.tenantWork.resolve(PaymentSyncService, payment.tenantId)
      ).sync(payment)
    );
  }

  /** Null for a payment that RevenueOps did not start. */
  private async findByReference(
    { stripeAccountId, tenantId }: StripeAccount,
    reference: string | null | undefined,
  ): Promise<OnlinePayment | null> {
    return reference
      ? this.prisma.onlinePayment.findFirst({
          where: { reference, stripeAccountId, tenantId },
        })
      : null;
  }

  /**
   * An event can come before the one that gave the id of the payment, so it is
   * then read from Stripe.
   */
  private async findByIntent(
    account: StripeAccount,
    intent: string | { id: string } | null,
  ): Promise<OnlinePayment | null> {
    const paymentIntentId = idOf(intent);

    if (!paymentIntentId) {
      return null;
    }

    const known = await this.prisma.onlinePayment.findFirst({
      where: {
        paymentIntentId,
        stripeAccountId: account.stripeAccountId,
        tenantId: account.tenantId,
      },
    });

    if (known) {
      return known;
    }

    const { id, metadata } = await this.stripe.api.paymentIntents.retrieve(
      paymentIntentId,
      {},
      { stripeAccount: account.stripeAccountId },
    );

    const payment = await this.findByReference(account, metadata.reference);

    return payment && { ...payment, paymentIntentId: id };
  }
}
