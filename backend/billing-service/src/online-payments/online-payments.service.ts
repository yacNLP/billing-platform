import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  Customer,
  Invoice,
  InvoiceStatus,
  OnlinePayment,
  OnlinePaymentOrigin,
  OnlinePaymentStatus,
  Prisma,
  StripeAccount,
} from '@prisma/client';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { errorMessage } from '../common/error.util';
import { TenantContext } from '../common/tenant/tenant.context';
import { toLocale } from '../email/email-template';
import { lockInvoice, remainingAmount } from '../invoices/invoice-settlement';
import { PrismaService } from '../prisma.service';
import { StripeClient } from '../stripe/stripe-client.service';
import { StripeCustomersService } from '../stripe/stripe-customers.service';
import { PaymentSyncService } from './payment-sync.service';

/** The shortest that Stripe accepts: an amount can change meanwhile. */
const SESSION_MINUTES = 31;
const MINUTE_MS = 60_000;

export const IN_PROGRESS: OnlinePaymentStatus[] = [
  OnlinePaymentStatus.OPEN,
  OnlinePaymentStatus.PROCESSING,
];

export type CheckoutResult = 'success' | 'canceled';
export type PayableInvoice = Invoice & { customer: Customer };

/** What a customer pays by themselves, on the page of their invoice. */
@Injectable()
export class OnlinePaymentsService {
  private readonly logger = new Logger(OnlinePaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly auditLogs: AuditLogsService,
    private readonly stripe: StripeClient,
    private readonly stripeCustomers: StripeCustomersService,
    private readonly paymentSync: PaymentSyncService,
  ) {}

  /** The account that can collect now, or null. */
  async findActiveAccount(): Promise<StripeAccount | null> {
    return this.stripe.isEnabled
      ? this.prisma.stripeAccount.findFirst({
          where: {
            tenantId: this.tenantContext.getTenantId(),
            tenant: { closedAt: null },
            disconnectedAt: null,
            chargesEnabled: true,
            isLive: this.stripe.isLive,
          },
        })
      : null;
  }

  findCurrent(invoiceId: number): Promise<OnlinePayment | null> {
    return this.prisma.onlinePayment.findFirst({
      where: {
        tenantId: this.tenantContext.getTenantId(),
        invoiceId,
        status: { in: IN_PROGRESS },
      },
    });
  }

  /** What can be paid now, for the page that shows the invoice. */
  async describe(invoice: Invoice) {
    const [account, current, contested] = await Promise.all([
      this.findActiveAccount(),
      this.findCurrent(invoice.id),
      this.prisma.invoiceRegularization.count({
        where: { invoiceId: invoice.id, resolvedAt: null },
      }),
    ]);
    const remaining = Math.max(remainingAmount(invoice), 0);
    const isDue =
      remaining > 0 &&
      (invoice.status === InvoiceStatus.ISSUED ||
        invoice.status === InvoiceStatus.OVERDUE);
    const isPaymentProcessing =
      current?.status === OnlinePaymentStatus.PROCESSING;

    return {
      remainingAmount: remaining,
      isPaymentProcessing,
      canPay:
        account !== null && isDue && !isPaymentProcessing && contested === 0,
      isTestMode: account !== null && !account.isLive,
    };
  }

  /**
   * The address of the Stripe page where the customer pays what remains due.
   * `returnUrl` is where they come back.
   */
  async startCheckout(
    invoice: PayableInvoice,
    returnUrl: (result: CheckoutResult) => string,
    savesMethod: boolean,
  ): Promise<{ url: string }> {
    const account = await this.findActiveAccount();

    if (!account) {
      throw new ConflictException('This invoice cannot be paid online');
    }

    await this.closePrevious(invoice);
    const stripeCustomer = await this.stripeCustomers.getOrCreate(
      account,
      invoice.customer,
    );
    const attempt = await this.reserve(invoice.id, account, {
      origin: OnlinePaymentOrigin.PAGE,
      savesMethod,
      expiresAt: new Date(Date.now() + SESSION_MINUTES * MINUTE_MS),
    });

    try {
      const metadata = { reference: attempt.reference };
      const session = await this.stripe.ask('checkout', (api) =>
        api.checkout.sessions.create(
          {
            mode: 'payment',
            customer: stripeCustomer.stripeCustomerId,
            client_reference_id: attempt.reference,
            expires_at: Math.floor(attempt.expiresAt!.getTime() / 1000),
            line_items: [
              {
                quantity: 1,
                price_data: {
                  currency: attempt.currency.toLowerCase(),
                  unit_amount: attempt.amount,
                  product_data: { name: invoice.invoiceNumber },
                },
              },
            ],
            locale: toLocale(invoice.customer.locale),
            metadata,
            payment_intent_data: {
              description: invoice.invoiceNumber,
              metadata,
              ...(savesMethod && { setup_future_usage: 'off_session' }),
            },
            success_url: returnUrl('success'),
            cancel_url: returnUrl('canceled'),
          },
          {
            stripeAccount: account.stripeAccountId,
            idempotencyKey: `checkout-${attempt.reference}`,
          },
        ),
      );

      if (!session.url) {
        throw new Error('Stripe gave no address for a checkout');
      }

      if (!(await this.publish(attempt, session.id))) {
        await this.stripe.ask('checkout expiration', (api) =>
          api.checkout.sessions.expire(
            session.id,
            {},
            { stripeAccount: account.stripeAccountId },
          ),
        );
        throw new ConflictException(
          'The balance of the invoice changed. Reload it and try again.',
        );
      }

      return { url: session.url };
    } catch (error: unknown) {
      // Nobody received an address, so nobody can pay with this attempt.
      await this.prisma.onlinePayment.updateMany({
        where: { id: attempt.id, checkoutSessionId: null },
        data: { status: OnlinePaymentStatus.CANCELED },
      });
      throw error;
    }
  }

  /**
   * Reserves the right to collect an invoice. The invoice is locked, and the
   * database allows a single attempt in progress for each one.
   */
  async reserve(
    invoiceId: number,
    account: StripeAccount,
    data: Pick<Prisma.OnlinePaymentUncheckedCreateInput, 'origin'> &
      Partial<
        Pick<
          Prisma.OnlinePaymentUncheckedCreateInput,
          'savesMethod' | 'expiresAt'
        >
      >,
  ): Promise<OnlinePayment> {
    const tenantId = this.tenantContext.getTenantId();

    return this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, tenantId, invoiceId);
      await this.assertPayable(tx, invoice);

      return tx.onlinePayment.create({
        data: {
          ...data,
          tenantId,
          invoiceId,
          amount: remainingAmount(invoice),
          currency: invoice.currency,
          stripeAccountId: account.stripeAccountId,
        },
      });
    });
  }

  /**
   * Links the page to its attempt, unless the invoice changed while Stripe
   * prepared it. Whatever changes the invoice afterwards finds this page, and
   * closes it: both hold the lock of the invoice.
   */
  private publish(
    { amount, id, invoiceId, tenantId }: OnlinePayment,
    checkoutSessionId: string,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const invoice = await lockInvoice(tx, tenantId, invoiceId);

      if (!(await this.isDue(tx, invoice, amount))) {
        return false;
      }

      await tx.onlinePayment.update({
        where: { id },
        data: { checkoutSessionId },
      });

      return true;
    });
  }

  /** Whether the amount reserved some time ago can still be asked for. */
  async isStillDue({
    amount,
    invoiceId,
    stripeAccountId,
    tenantId,
  }: OnlinePayment): Promise<boolean> {
    const account = await this.findActiveAccount();

    return (
      account?.stripeAccountId === stripeAccountId &&
      this.prisma.$transaction(async (tx) =>
        this.isDue(tx, await lockInvoice(tx, tenantId, invoiceId), amount),
      )
    );
  }

  private async isDue(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
    amount: number,
  ): Promise<boolean> {
    return (
      amount > 0 &&
      remainingAmount(invoice) === amount &&
      invoice.status !== InvoiceStatus.PAID &&
      invoice.status !== InvoiceStatus.VOID &&
      (await tx.invoiceRegularization.count({
        where: { invoiceId: invoice.id, resolvedAt: null },
      })) === 0
    );
  }

  /** Reads the attempt in progress again, when the customer comes back. */
  async refresh(invoiceId: number): Promise<void> {
    const attempt = await this.findCurrent(invoiceId);

    if (attempt?.checkoutSessionId || attempt?.paymentIntentId) {
      // The event of Stripe says the same: the page only knows it earlier.
      await this.paymentSync.sync(attempt).catch((error: unknown) => {
        this.logger.warn(
          `payment not refreshed id=${attempt.id}: ${errorMessage(error)}`,
        );
      });
    }
  }

  async stopAutoPay(customerId: number): Promise<void> {
    const tenantId = this.tenantContext.getTenantId();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.stripeCustomer.updateMany({
        where: { customerId, tenantId, autoPaySince: { not: null } },
        data: { autoPaySince: null },
      });
      // Nor by a payment that is still in progress.
      await tx.onlinePayment.updateMany({
        where: { tenantId, invoice: { customerId }, savesMethod: true },
        data: { savesMethod: false },
      });
      await tx.paymentMethodSetup.updateMany({
        where: { tenantId, customerId, closedAt: null },
        data: { closedAt: new Date() },
      });

      if (count > 0) {
        await this.auditLogs.recordIn(tx, [
          {
            action: AuditLogAction.AutoPayStopped,
            entityType: AuditLogEntityType.Customer,
            entityId: customerId,
          },
        ]);
      }
    });
  }

  async findAutoPay(customerId: number) {
    const tenantId = this.tenantContext.getTenantId();
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, tenantId },
      select: { stripeCustomer: true },
    });

    if (!customer) {
      throw new NotFoundException(`Customer with id ${customerId} not found`);
    }

    const method = customer.stripeCustomer?.autoPaySince
      ? customer.stripeCustomer
      : null;

    return {
      isAutoPayEnabled: method !== null,
      autoPaySince: method?.autoPaySince ?? null,
      paymentMethodType: method?.paymentMethodType ?? null,
      paymentMethodLabel: method?.paymentMethodLabel ?? null,
    };
  }

  private async assertPayable(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
  ): Promise<void> {
    if (
      remainingAmount(invoice) <= 0 ||
      invoice.status === InvoiceStatus.PAID ||
      invoice.status === InvoiceStatus.VOID
    ) {
      throw new ConflictException('Nothing remains to pay on this invoice');
    }

    const [contested, inProgress] = [
      await tx.invoiceRegularization.count({
        where: { invoiceId: invoice.id, resolvedAt: null },
      }),
      await tx.onlinePayment.count({
        where: { invoiceId: invoice.id, status: { in: IN_PROGRESS } },
      }),
    ];

    if (contested > 0) {
      throw new ConflictException('This invoice cannot be paid online');
    }

    if (inProgress > 0) {
      throw new ConflictException('A payment of this invoice is in progress');
    }
  }

  /**
   * Starting again closes the page opened before, in another tab for example.
   * It fails when that page was just paid: the caller is then told.
   */
  private async closePrevious({ id }: Invoice): Promise<void> {
    const attempt = await this.findCurrent(id);

    if (
      attempt?.origin !== OnlinePaymentOrigin.PAGE ||
      attempt.status !== OnlinePaymentStatus.OPEN
    ) {
      return;
    }

    if (!attempt.checkoutSessionId) {
      // Being created by another request, or left by a stopped process.
      if (attempt.expiresAt && attempt.expiresAt < new Date()) {
        await this.cancel(attempt);
      }

      return;
    }

    const current = await this.stripe.ask('checkout check', () =>
      this.paymentSync.sync(attempt),
    );

    if (current.status !== OnlinePaymentStatus.OPEN) {
      return;
    }

    await this.stripe.ask('checkout expiration', (api) =>
      api.checkout.sessions.expire(
        attempt.checkoutSessionId!,
        {},
        { stripeAccount: attempt.stripeAccountId },
      ),
    );
    await this.cancel(attempt);
  }

  private async cancel({ id }: OnlinePayment): Promise<void> {
    await this.prisma.onlinePayment.updateMany({
      where: { id, status: OnlinePaymentStatus.OPEN },
      data: { status: OnlinePaymentStatus.CANCELED },
    });
  }
}
