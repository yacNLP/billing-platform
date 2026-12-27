import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Customer, PaymentMethodSetup, Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { errorMessage } from '../common/error.util';
import { TenantContext } from '../common/tenant/tenant.context';
import { toLocale } from '../email/email-template';
import { PrismaService } from '../prisma.service';
import { StripeClient } from '../stripe/stripe-client.service';
import { StripeCustomersService } from '../stripe/stripe-customers.service';
import { getTenantCurrency } from '../tenant-settings/tenant-currency';
import {
  CheckoutResult,
  OnlinePaymentsService,
} from './online-payments.service';
import { isReusable, rememberMethod } from './payment-method';
import { expanded } from './stripe-types';

/**
 * Lets a customer give or replace the method that pays their next invoices, on a
 * page of Stripe where nothing is paid.
 */
@Injectable()
export class PaymentMethodSetupsService {
  private readonly logger = new Logger(PaymentMethodSetupsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly stripe: StripeClient,
    private readonly stripeCustomers: StripeCustomersService,
    private readonly payments: OnlinePaymentsService,
  ) {}

  async start(
    customer: Customer,
    returnUrl: (result: CheckoutResult) => string,
  ): Promise<{ url: string }> {
    const tenantId = this.tenantContext.getTenantId();
    const account = await this.payments.findActiveAccount();

    if (!account) {
      throw new ConflictException('Online payments are not available');
    }

    const { stripeAccountId } = account;
    const { stripeCustomerId } = await this.stripeCustomers.getOrCreate(
      account,
      customer,
    );
    const [currency, setup] = await Promise.all([
      getTenantCurrency(this.prisma, tenantId),
      this.replace(tenantId, customer.id, stripeAccountId),
    ]);
    const metadata = { reference: setup.reference };
    const session = await this.stripe.ask('payment method page', (api) =>
      api.checkout.sessions.create(
        {
          mode: 'setup',
          currency: currency.toLowerCase(),
          customer: stripeCustomerId,
          client_reference_id: setup.reference,
          locale: toLocale(customer.locale),
          metadata,
          setup_intent_data: { metadata },
          success_url: returnUrl('success'),
          cancel_url: returnUrl('canceled'),
        },
        {
          stripeAccount: stripeAccountId,
          idempotencyKey: `setup-${setup.reference}`,
        },
      ),
    );

    if (!session.url) {
      throw new Error('Stripe gave no address for a payment method');
    }

    await this.prisma.paymentMethodSetup.update({
      where: { id: setup.id },
      data: { checkoutSessionId: session.id },
    });

    return { url: session.url };
  }

  /** When the customer comes back, maybe before the event of Stripe. */
  async refresh(customerId: number): Promise<void> {
    const setup = await this.prisma.paymentMethodSetup.findFirst({
      where: {
        customerId,
        tenantId: this.tenantContext.getTenantId(),
        closedAt: null,
      },
    });

    if (setup) {
      await this.sync(setup).catch((error: unknown) => {
        this.logger.warn(
          `payment method not refreshed id=${setup.id}: ${errorMessage(error)}`,
        );
      });
    }
  }

  /** Reads the page again at Stripe. It counts once. */
  async sync(setup: PaymentMethodSetup): Promise<void> {
    if (setup.closedAt || !setup.checkoutSessionId) {
      return;
    }

    const session = await this.stripe.api.checkout.sessions.retrieve(
      setup.checkoutSessionId,
      { expand: ['setup_intent.payment_method'] },
      { stripeAccount: setup.stripeAccountId },
    );
    const intent = expanded(session.setup_intent);
    const method = expanded(intent?.payment_method);
    const isDone = intent?.status === 'succeeded' && method;

    if (!isDone && session.status !== 'expired') {
      return;
    }

    const { customerId, id, stripeAccountId, tenantId } = setup;
    await this.prisma.$transaction(async (tx) => {
      // Nothing when the customer has chosen something else meanwhile.
      const { count } = await tx.paymentMethodSetup.updateMany({
        where: { id, tenantId, closedAt: null },
        data: { closedAt: new Date() },
      });

      if (count > 0 && isDone && isReusable(method)) {
        await rememberMethod(tx, this.auditLogs, {
          customerId,
          method,
          stripeAccountId,
          tenantId,
        });
      }
    });
  }

  /** A single page is open for a customer: only the last one counts. */
  private async replace(
    tenantId: number,
    customerId: number,
    stripeAccountId: string,
  ): Promise<PaymentMethodSetup> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.paymentMethodSetup.updateMany({
          where: { tenantId, customerId, closedAt: null },
          data: { closedAt: new Date() },
        });

        return tx.paymentMethodSetup.create({
          data: { tenantId, customerId, stripeAccountId },
        });
      });
    } catch (error: unknown) {
      // The same button pressed twice.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('This page is already being opened');
      }

      throw error;
    }
  }
}
