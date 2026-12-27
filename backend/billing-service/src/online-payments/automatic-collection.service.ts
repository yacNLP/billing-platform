import { Injectable, Logger } from '@nestjs/common';
import {
  Customer,
  Invoice,
  InvoiceStatus,
  OnlinePayment,
  OnlinePaymentOrigin,
  OnlinePaymentStatus,
  StripeAccount,
  StripeCustomer,
} from '@prisma/client';
import Stripe from 'stripe';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { processEach, summarize } from '../common/process-each';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { isRefusal, StripeClient } from '../stripe/stripe-client.service';
import { StripeCustomersService } from '../stripe/stripe-customers.service';
import { canRetry } from './online-payment-errors';
import { OnlineRefundsService } from './online-refunds.service';
import { IN_PROGRESS, OnlinePaymentsService } from './online-payments.service';
import { PaymentSyncService } from './payment-sync.service';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days to wait after each automatic failure. Then the customer has to act. */
const RETRY_DAYS = [3, 5];
/** Longer than a request to Stripe with its retries: nobody waits any more. */
const REQUEST_MS = 5 * 60_000;

type DueInvoice = Invoice & {
  customer: Customer & { stripeCustomer: StripeCustomer | null };
  onlinePayments: OnlinePayment[];
};

/**
 * Charges the invoices that are due to the customers who agreed to it, and
 * checks with Stripe what is still in progress, for an event that never came.
 */
@Injectable()
export class AutomaticCollectionService {
  private readonly logger = new Logger(AutomaticCollectionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly stripe: StripeClient,
    private readonly stripeCustomers: StripeCustomersService,
    private readonly onlinePayments: OnlinePaymentsService,
    private readonly onlineRefunds: OnlineRefundsService,
    private readonly paymentSync: PaymentSyncService,
  ) {}

  async run(now = new Date()): Promise<JobSummary> {
    if (!this.stripe.isEnabled) {
      return { scanned: 0, updated: 0, skipped: 0, failed: 0 };
    }

    const pending = await this.prisma.onlinePayment.findMany({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        status: { in: IN_PROGRESS },
      },
      orderBy: { id: 'asc' },
    });
    const reconciled = await processEach(
      pending,
      'online payment check',
      this.logger,
      (attempt) => this.reconcile(attempt, now),
    );
    const refunds = await this.onlineRefunds.reconcile();
    const account = await this.onlinePayments.findActiveAccount();
    const due = account ? await this.findDue(account, now) : [];
    const erased = await this.stripeCustomers.eraseAnonymized(
      this.tenantContext.getTenantId(),
    );
    const collected = await processEach(
      due,
      'automatic payment',
      this.logger,
      (invoice) => this.collect(invoice, account!),
    );

    return summarize(
      'collect payments',
      pending.length + refunds.scanned + due.length + erased.scanned,
      {
        updated:
          reconciled.updated +
          refunds.updated +
          collected.updated +
          erased.updated,
        failed:
          reconciled.failed + refunds.failed + collected.failed + erased.failed,
      },
      this.logger,
    );
  }

  private async findDue(
    { stripeAccountId }: StripeAccount,
    now: Date,
  ): Promise<DueInvoice[]> {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE] },
        dueAt: { lte: now },
        regularizations: { none: { resolvedAt: null } },
        // Money that was given back, or contested, is not taken again.
        onlinePayments: {
          none: { status: { in: [...IN_PROGRESS, 'SUCCEEDED'] } },
        },
        customer: {
          stripeCustomer: { stripeAccountId, autoPaySince: { not: null } },
        },
      },
      include: {
        customer: { include: { stripeCustomer: true } },
        onlinePayments: {
          where: { origin: 'AUTOMATIC', status: 'FAILED' },
          orderBy: { id: 'desc' },
        },
      },
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
    });

    return invoices.filter((invoice) => this.isTimeToCharge(invoice, now));
  }

  private isTimeToCharge(
    { customer, onlinePayments }: DueInvoice,
    now: Date,
  ): boolean {
    // A new payment method starts again from zero.
    const failures = onlinePayments.filter(
      ({ createdAt }) => createdAt > customer.stripeCustomer!.autoPaySince!,
    );

    if (failures.length === 0) {
      return true;
    }

    const delay = RETRY_DAYS[failures.length - 1];
    const [last] = failures;

    return (
      delay !== undefined &&
      canRetry(last.failureCode) &&
      last.updatedAt.getTime() + delay * DAY_MS <= now.getTime()
    );
  }

  private async collect(
    invoice: DueInvoice,
    account: StripeAccount,
  ): Promise<boolean> {
    const attempt = await this.onlinePayments.reserve(invoice.id, account, {
      origin: OnlinePaymentOrigin.AUTOMATIC,
    });

    return this.follow(
      attempt,
      // Read now: the customer can have stopped since the list was made.
      await this.createIntent(
        attempt,
        await this.prisma.stripeCustomer.findUnique({
          where: { customerId: invoice.customerId },
        }),
      ),
    );
  }

  private async reconcile(attempt: OnlinePayment, now: Date): Promise<boolean> {
    if (attempt.checkoutSessionId || attempt.paymentIntentId) {
      const { status } = await this.paymentSync.sync(attempt);

      return status !== attempt.status;
    }

    if (attempt.origin === OnlinePaymentOrigin.PAGE) {
      // The customer never received the address of this page.
      const { count } = await this.prisma.onlinePayment.updateMany({
        where: {
          id: attempt.id,
          checkoutSessionId: null,
          expiresAt: { lt: now },
        },
        data: { status: OnlinePaymentStatus.CANCELED },
      });

      return count > 0;
    }

    return this.resume(attempt);
  }

  /**
   * An attempt interrupted while it asked Stripe: maybe collected, maybe not.
   * What Stripe knows is followed. Otherwise the invoice is read again, because
   * it can have been paid or credited since the amount was reserved.
   */
  private async resume(attempt: OnlinePayment): Promise<boolean> {
    if (!(await this.takeOver(attempt))) {
      return false;
    }

    const invoice = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: attempt.invoiceId, tenantId: attempt.tenantId },
      include: { customer: { include: { stripeCustomer: true } } },
    });
    const { stripeCustomer } = invoice.customer;
    const known = await this.findIntent(attempt, stripeCustomer);

    if (known) {
      return this.follow(attempt, known);
    }

    // The next step of the job reserves what is really due, if anything is.
    return this.follow(
      attempt,
      (await this.onlinePayments.isStillDue(attempt))
        ? await this.createIntent(attempt, stripeCustomer)
        : null,
    );
  }

  /** False when another process may still be waiting for the answer of Stripe. */
  private async takeOver({ id, updatedAt }: OnlinePayment): Promise<boolean> {
    if (Date.now() - updatedAt.getTime() < REQUEST_MS) {
      return false;
    }

    const { count } = await this.prisma.onlinePayment.updateMany({
      where: {
        id,
        updatedAt,
        status: OnlinePaymentStatus.OPEN,
        paymentIntentId: null,
      },
      data: { updatedAt: new Date() },
    });

    return count > 0;
  }

  /** Without a payment at Stripe, the attempt ends: nothing was collected. */
  private async follow(
    attempt: OnlinePayment,
    paymentIntentId: string | null,
  ): Promise<boolean> {
    if (!paymentIntentId) {
      // Unless an event of Stripe said something else meanwhile.
      await this.prisma.onlinePayment.updateMany({
        where: {
          id: attempt.id,
          status: OnlinePaymentStatus.OPEN,
          paymentIntentId: null,
        },
        data: { status: OnlinePaymentStatus.CANCELED },
      });
      return false;
    }

    const known = await this.prisma.onlinePayment.update({
      where: { id: attempt.id },
      data: { paymentIntentId },
    });
    const { status } = await this.paymentSync.sync(known);

    return status !== OnlinePaymentStatus.FAILED;
  }

  /**
   * What an interrupted attempt left at Stripe. Its idempotency key protects it
   * for a day only, less than the time between two runs.
   */
  private async findIntent(
    attempt: OnlinePayment,
    stripeCustomer: StripeCustomer | null,
  ): Promise<string | null> {
    if (!stripeCustomer) {
      return null;
    }

    const intents = this.stripe.api.paymentIntents.list(
      {
        customer: stripeCustomer.stripeCustomerId,
        created: { gte: Math.floor(attempt.createdAt.getTime() / 1000) - 60 },
        limit: 100,
      },
      { stripeAccount: attempt.stripeAccountId },
    );

    for await (const { id, metadata } of intents) {
      if (metadata.reference === attempt.reference) {
        return id;
      }
    }

    return null;
  }

  /** Null when the customer took their agreement back meanwhile. */
  private async createIntent(
    attempt: OnlinePayment,
    stripeCustomer: StripeCustomer | null,
  ): Promise<string | null> {
    if (
      !stripeCustomer?.autoPaySince ||
      !stripeCustomer.paymentMethodId ||
      !stripeCustomer.paymentMethodType
    ) {
      return null;
    }

    try {
      const { id } = await this.stripe.api.paymentIntents.create(
        {
          amount: attempt.amount,
          currency: attempt.currency.toLowerCase(),
          customer: stripeCustomer.stripeCustomerId,
          payment_method: stripeCustomer.paymentMethodId,
          allowed_payment_method_types: [stripeCustomer.paymentMethodType],
          confirm: true,
          off_session: true,
          metadata: { reference: attempt.reference },
        },
        {
          stripeAccount: attempt.stripeAccountId,
          idempotencyKey: `charge-${attempt.reference}`,
        },
      );

      return id;
    } catch (error: unknown) {
      // A refusal of the bank: the payment exists, and says why it failed.
      if (error instanceof Stripe.errors.StripeCardError) {
        const id = error.payment_intent?.id;

        if (id) {
          return id;
        }
      }

      // Nothing was created. Otherwise the attempt stays, and is checked later.
      if (isRefusal(error)) {
        await this.prisma.onlinePayment.update({
          where: { id: attempt.id },
          data: { status: OnlinePaymentStatus.CANCELED },
        });
      }

      throw error;
    }
  }
}
