import { Injectable } from '@nestjs/common';
import {
  InvoiceStatus,
  PaymentStatus,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import { Paginated } from '../common/dto/paginated.type';
import { TenantContext } from '../common/tenant/tenant.context';
import { remainingAmount } from '../invoices/invoice-settlement';
import { findMissingDetails } from '../invoices/invoice-requirements';
import { PrismaService } from '../prisma.service';
import { LIVE_STATUSES } from '../subscriptions/live-statuses';
import { getSuspensionDecisionDays } from '../tenant-settings/suspension-decision';
import {
  BILLED_STATUSES,
  SubscriptionBillingService,
} from '../subscriptions/subscription-billing.service';
import { RevenueActionResponseDto } from './dto/revenue-action-response.dto';
import { RevenueActionsQueryDto } from './dto/revenue-actions-query.dto';
import { EInvoiceActionsService } from './e-invoice-actions.service';
import { RevenueActionSeverity } from './revenue-action-severity.enum';
import { RevenueActionType } from './revenue-action-type.enum';

const DAY_MS = 24 * 60 * 60 * 1000;

/** How early missing details are asked for, before an invoice needs them. */
const NOTICE_DAYS = 7;

type ActionBuilder = {
  types: RevenueActionType[];
  severity: RevenueActionSeverity;
  build: () => Promise<RevenueActionResponseDto[]>;
};

@Injectable()
export class RevenueActionsService {
  private static readonly OVERDUE_INVOICE_RULE = 'overdue-invoice';
  private static readonly PAST_DUE_SUBSCRIPTION_RULE = 'past-due-subscription';
  private static readonly FAILED_PAYMENT_RULE = 'failed-payment';

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
    private readonly subscriptionBilling: SubscriptionBillingService,
    private readonly eInvoiceActions: EInvoiceActionsService,
  ) {}

  async findAll(
    query: RevenueActionsQueryDto,
  ): Promise<Paginated<RevenueActionResponseDto>> {
    const tenantId = this.tenantContext.getTenantId();

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;

    if (query.severity === RevenueActionSeverity.LOW) {
      return {
        data: [],
        total: 0,
        page,
        pageSize,
        totalPages: 0,
      };
    }

    // Invoices first, then what needs a decision, then what to follow up.
    const builders: ActionBuilder[] = [
      {
        types: [RevenueActionType.OVERDUE_INVOICE],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildOverdueInvoiceActions(tenantId),
      },
      {
        types: [RevenueActionType.PAYMENT_DISPUTE],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildDisputeActions(tenantId),
      },
      {
        types: [RevenueActionType.E_INVOICE],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.eInvoiceActions.findAll(),
      },
      {
        types: [RevenueActionType.INVOICE_REGULARIZATION],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildRegularizationActions(tenantId),
      },
      {
        types: [
          RevenueActionType.SUSPENSION_DECISION,
          RevenueActionType.PAST_DUE_SUBSCRIPTION,
          RevenueActionType.REPLACED_SUBSCRIPTION,
        ],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildPastDueSubscriptionActions(tenantId),
      },
      {
        types: [RevenueActionType.READY_TO_RESUME],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildReadyToResumeActions(tenantId),
      },
      {
        types: [RevenueActionType.INCOMPLETE_DETAILS],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildIncompleteDetailsActions(tenantId),
      },
      {
        types: [RevenueActionType.BILLING_CATCH_UP],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildCatchUpActions(),
      },
      {
        types: [RevenueActionType.FAILED_JOB],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildFailedJobActions(tenantId),
      },
      {
        types: [RevenueActionType.REFUND_DUE],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildRefundActions(tenantId),
      },
      {
        types: [RevenueActionType.FAILED_PAYMENT],
        severity: RevenueActionSeverity.MEDIUM,
        build: () => this.buildFailedPaymentActions(tenantId),
      },
      {
        types: [RevenueActionType.CUSTOMER_CANCELLATION],
        severity: RevenueActionSeverity.MEDIUM,
        build: () => this.buildCustomerCancellationActions(tenantId),
      },
    ];
    const actionGroups = await Promise.all(
      builders
        .filter(
          ({ types, severity }) =>
            (!query.type || types.includes(query.type)) &&
            (!query.severity || severity === query.severity),
        )
        .map(({ build }) => build()),
    );

    const actions = actionGroups
      .flat()
      .filter(({ type }) => !query.type || type === query.type);
    const total = actions.length;
    const skip = (page - 1) * pageSize;

    return {
      data: actions.slice(skip, skip + pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  private async buildOverdueInvoiceActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const where: Prisma.InvoiceWhereInput = {
      tenantId,
      status: InvoiceStatus.OVERDUE,
      amountPaid: {
        lt: this.prisma.invoice.fields.amountDue,
      },
    };

    const invoices = await this.prisma.invoice.findMany({
      where,
      orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        customerId: true,
        subscriptionId: true,
        invoiceNumber: true,
        amountDue: true,
        amountPaid: true,
        amountCredited: true,
        currency: true,
        dueAt: true,
      },
    });

    return invoices.map((invoice): RevenueActionResponseDto => ({
      key: `${RevenueActionsService.OVERDUE_INVOICE_RULE}:invoice:${invoice.id}`,
      severity: RevenueActionSeverity.HIGH,
      type: RevenueActionType.OVERDUE_INVOICE,
      title: `Overdue invoice ${invoice.invoiceNumber}`,
      description: `${invoice.invoiceNumber} is overdue and still has an outstanding balance.`,
      entityType: 'invoice',
      entityId: invoice.id,
      amount: remainingAmount(invoice),
      currency: invoice.currency,
      suggestedAction: 'Review invoice and collect payment',
      createdFromRule: RevenueActionsService.OVERDUE_INVOICE_RULE,
      metadata: {
        invoiceNumber: invoice.invoiceNumber,
        customerId: invoice.customerId,
        subscriptionId: invoice.subscriptionId,
        dueAt: invoice.dueAt.toISOString(),
      },
    }));
  }

  /** The bank decides against the company when it does not answer in time. */
  private async buildDisputeActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const disputes = await this.prisma.paymentDispute.findMany({
      where: {
        tenantId,
        status: { in: ['needs_response', 'warning_needs_response'] },
      },
      orderBy: [{ respondBy: 'asc' }, { id: 'asc' }],
      include: {
        payment: {
          select: { invoice: { select: { id: true, invoiceNumber: true } } },
        },
      },
    });

    return disputes.map(
      ({ payment: { invoice }, ...dispute }): RevenueActionResponseDto => ({
        key: `payment-dispute:${dispute.id}`,
        severity: RevenueActionSeverity.HIGH,
        type: RevenueActionType.PAYMENT_DISPUTE,
        title: `Contested payment of ${invoice.invoiceNumber}`,
        description: `The customer contests a payment of ${invoice.invoiceNumber} with their bank.`,
        entityType: 'invoice',
        entityId: invoice.id,
        amount: dispute.amount,
        currency: dispute.currency,
        suggestedAction: 'Answer in Stripe with your evidence',
        createdFromRule: 'payment-dispute',
        metadata: {
          reason: dispute.reason,
          respondBy: dispute.respondBy?.toISOString() ?? null,
        },
      }),
    );
  }

  /** One action per subscription: the most useful one for its situation. */
  private async buildPastDueSubscriptionActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const decisionDays = await getSuspensionDecisionDays(this.prisma, tenantId);
    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        tenantId,
        OR: [
          { status: SubscriptionStatus.PAST_DUE },
          { isReplaced: true, status: { in: LIVE_STATUSES } },
        ],
      },
      orderBy: [{ currentPeriodEnd: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        customerId: true,
        planId: true,
        isReplaced: true,
        currentPeriodEnd: true,
        invoices: {
          where: {
            status: InvoiceStatus.OVERDUE,
            amountPaid: { lt: this.prisma.invoice.fields.amountDue },
          },
          orderBy: { dueAt: 'asc' },
          take: 1,
          select: { dueAt: true },
        },
      },
    });

    return subscriptions.map((subscription): RevenueActionResponseDto => {
      const [oldestOverdueInvoice] = subscription.invoices;
      const daysOverdue = oldestOverdueInvoice
        ? Math.floor(
            (Date.now() - oldestOverdueInvoice.dueAt.getTime()) / DAY_MS,
          )
        : 0;
      const action = {
        severity: RevenueActionSeverity.HIGH,
        entityType: 'subscription',
        entityId: subscription.id,
        metadata: {
          customerId: subscription.customerId,
          planId: subscription.planId,
          currentPeriodEnd: subscription.currentPeriodEnd.toISOString(),
          daysOverdue,
        },
      };

      if (subscription.isReplaced) {
        return {
          ...action,
          key: `replaced-subscription:subscription:${subscription.id}`,
          type: RevenueActionType.REPLACED_SUBSCRIPTION,
          title: `Subscription #${subscription.id} was replaced`,
          description: `The customer has another subscription. Subscription #${subscription.id} is no longer billed until you decide, and its debt stays due.`,
          suggestedAction: 'Cancel it, or keep it if it still runs',
          createdFromRule: 'replaced-subscription',
        };
      }

      if (daysOverdue >= decisionDays) {
        return {
          ...action,
          key: `suspension-decision:subscription:${subscription.id}`,
          type: RevenueActionType.SUSPENSION_DECISION,
          title: `Decide on the suspension of subscription #${subscription.id}`,
          description: `The oldest unpaid invoice is ${daysOverdue} days late. The service is maintained and billed until you confirm its suspension.`,
          suggestedAction:
            'Suspend the service, then confirm the effective date here',
          createdFromRule: 'suspension-decision',
        };
      }

      return {
        ...action,
        key: `${RevenueActionsService.PAST_DUE_SUBSCRIPTION_RULE}:subscription:${subscription.id}`,
        type: RevenueActionType.PAST_DUE_SUBSCRIPTION,
        title: `Past due subscription #${subscription.id}`,
        description: `Subscription #${subscription.id} is past due and needs billing review.`,
        suggestedAction: 'Review subscription billing status',
        createdFromRule: RevenueActionsService.PAST_DUE_SUBSCRIPTION_RULE,
      };
    });
  }

  private async buildRegularizationActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const pending = await this.prisma.invoiceRegularization.findMany({
      where: { tenantId, resolvedAt: null },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        suspension: { select: { subscriptionId: true } },
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            amountDue: true,
            currency: true,
          },
        },
      },
    });

    return pending.map(
      ({ id, invoice, suspension }): RevenueActionResponseDto => ({
        key: `invoice-regularization:${id}`,
        severity: RevenueActionSeverity.HIGH,
        type: RevenueActionType.INVOICE_REGULARIZATION,
        title: `Decide on invoice ${invoice.invoiceNumber}`,
        description: `${invoice.invoiceNumber} was issued for a period that starts after the suspension of subscription #${suspension.subscriptionId}.`,
        entityType: 'invoice',
        entityId: invoice.id,
        amount: invoice.amountDue,
        currency: invoice.currency,
        suggestedAction: 'Void it, keep it due, or record its refund',
        createdFromRule: 'invoice-regularization',
        metadata: { subscriptionId: suspension.subscriptionId },
      }),
    );
  }

  private async buildReadyToResumeActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        tenantId,
        status: SubscriptionStatus.SUSPENDED,
        isReplaced: false,
        // These block the resumption, and have their own action.
        suspensions: {
          none: { regularizations: { some: { resolvedAt: null } } },
        },
        invoices: {
          none: {
            amountPaid: { lt: this.prisma.invoice.fields.amountDue },
            OR: [
              { status: InvoiceStatus.OVERDUE },
              { status: InvoiceStatus.ISSUED, dueAt: { lt: new Date() } },
            ],
          },
        },
      },
      orderBy: { id: 'asc' },
      select: { id: true, customerId: true, planId: true },
    });

    return subscriptions.map(
      ({ id, customerId, planId }): RevenueActionResponseDto => ({
        key: `ready-to-resume:subscription:${id}`,
        severity: RevenueActionSeverity.HIGH,
        type: RevenueActionType.READY_TO_RESUME,
        title: `Subscription #${id} is ready to resume`,
        description: `Subscription #${id} is suspended and has no overdue debt left.`,
        entityType: 'subscription',
        entityId: id,
        suggestedAction:
          'Resume the service, then confirm the effective date here',
        createdFromRule: 'ready-to-resume',
        metadata: { customerId, planId },
      }),
    );
  }

  /** Until the last period ends, the customer can still change their mind. */
  private async buildCustomerCancellationActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        tenantId,
        status: { in: LIVE_STATUSES },
        cancelAtPeriodEnd: true,
        isCanceledByCustomer: true,
      },
      orderBy: [{ currentPeriodEnd: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        customerId: true,
        planId: true,
        currentPeriodEnd: true,
        customer: { select: { name: true } },
      },
    });

    return subscriptions.map(
      ({
        customer,
        customerId,
        currentPeriodEnd,
        id,
        planId,
      }): RevenueActionResponseDto => ({
        key: `customer-cancellation:subscription:${id}`,
        severity: RevenueActionSeverity.MEDIUM,
        type: RevenueActionType.CUSTOMER_CANCELLATION,
        title: `${customer.name} canceled subscription #${id}`,
        description: `The customer asked on the portal to end subscription #${id} on ${currentPeriodEnd.toISOString().slice(0, 10)}.`,
        entityType: 'subscription',
        entityId: id,
        suggestedAction: 'Contact the customer before the last period ends',
        createdFromRule: 'customer-cancellation',
        metadata: {
          customerId,
          customerName: customer.name,
          planId,
          currentPeriodEnd: currentPeriodEnd.toISOString(),
        },
      }),
    );
  }

  /** Customers who paid too much, or whose paid invoice was credited since. */
  private async buildRefundActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        tenantId,
        status: InvoiceStatus.PAID,
        OR: [
          { amountCredited: { gt: 0 } },
          { amountPaid: { gt: this.prisma.invoice.fields.amountDue } },
        ],
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        customerId: true,
        invoiceNumber: true,
        amountDue: true,
        amountPaid: true,
        amountCredited: true,
        currency: true,
      },
    });

    return invoices
      .filter((invoice) => remainingAmount(invoice) < 0)
      .map((invoice): RevenueActionResponseDto => ({
        key: `refund-due:invoice:${invoice.id}`,
        severity: RevenueActionSeverity.HIGH,
        type: RevenueActionType.REFUND_DUE,
        title: `Refund due on invoice ${invoice.invoiceNumber}`,
        description: `The customer paid more than what ${invoice.invoiceNumber} asks for.`,
        entityType: 'invoice',
        entityId: invoice.id,
        amount: -remainingAmount(invoice),
        currency: invoice.currency,
        suggestedAction: 'Give the money back, then record the refund',
        createdFromRule: 'refund-due',
        metadata: { customerId: invoice.customerId },
      }));
  }

  /**
   * The subscriptions that a job cannot bill, or could not in the coming days.
   * One action for the company, else one for each customer to complete.
   */
  private async buildIncompleteDetailsActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const soon = new Date(Date.now() + NOTICE_DAYS * DAY_MS);
    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        tenantId,
        status: { in: BILLED_STATUSES },
        isReplaced: false,
        OR: [
          { cancelAtPeriodEnd: false, currentPeriodEnd: { lt: soon } },
          // The first period of one that starts later.
          {
            trialEnd: null,
            currentPeriodStart: { lt: soon },
            invoices: { none: {} },
          },
        ],
      },
      orderBy: { id: 'asc' },
      select: { customerId: true },
    });

    if (subscriptions.length === 0) {
      return [];
    }

    const customerIds = subscriptions.map(({ customerId }) => customerId);
    const getMissing = await findMissingDetails(
      this.prisma,
      tenantId,
      customerIds,
    );
    const action = {
      severity: RevenueActionSeverity.HIGH,
      type: RevenueActionType.INCOMPLETE_DETAILS,
      suggestedAction:
        'Complete them: the next run of the automatic tasks bills what waited',
      createdFromRule: 'incomplete-details',
    };
    const { seller } = getMissing(customerIds[0]).missing;

    if (seller.length > 0) {
      return [
        {
          ...action,
          key: 'incomplete-details:settings',
          title: 'Your invoices are blocked: the settings are incomplete',
          description: `Missing from the settings: ${seller.join(', ')}`,
          entityType: 'tenant_settings',
          entityId: tenantId,
          metadata: { subscriptions: subscriptions.length },
        },
      ];
    }

    return [...new Set(customerIds)].flatMap((customerId) => {
      const { missing, name } = getMissing(customerId);

      return missing.customer.length > 0
        ? [
            {
              ...action,
              key: `incomplete-details:customer:${customerId}`,
              title: `The invoices of ${name} are blocked`,
              description: `Missing from the customer: ${missing.customer.join(', ')}`,
              entityType: 'customer',
              entityId: customerId,
              metadata: { customerId },
            },
          ]
        : [];
    });
  }

  private async buildCatchUpActions(): Promise<RevenueActionResponseDto[]> {
    const items = await this.subscriptionBilling.previewCatchUps();

    return items.map(
      ({ subscriptionId, customerId, invoices }): RevenueActionResponseDto => ({
        key: `billing-catch-up:subscription:${subscriptionId}`,
        severity: RevenueActionSeverity.HIGH,
        type: RevenueActionType.BILLING_CATCH_UP,
        title: `Billing catch-up for subscription #${subscriptionId}`,
        description: `Subscription #${subscriptionId} missed several periods, which are not billed automatically.`,
        entityType: 'subscription',
        entityId: subscriptionId,
        amount: invoices.reduce((sum, { amount }) => sum + amount, 0),
        currency: invoices[0]?.currency,
        suggestedAction:
          'Review the renewal preview in Automatic tasks, then confirm the catch-up',
        createdFromRule: 'billing-catch-up',
        metadata: { customerId, invoices: invoices.length },
      }),
    );
  }

  /** The scheduled jobs that failed and did not succeed since. */
  private async buildFailedJobActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const lastRuns = await this.prisma.jobRun.findMany({
      where: {
        tenantId,
        OR: [
          { status: 'SUCCEEDED' },
          { status: 'FAILED', trigger: 'SCHEDULE' },
        ],
      },
      orderBy: [{ job: 'asc' }, { id: 'desc' }],
      distinct: ['job'],
      select: { id: true, job: true, status: true, failed: true },
    });

    return lastRuns
      .filter(({ status }) => status === 'FAILED')
      .map(({ id, job, failed }): RevenueActionResponseDto => ({
        key: `failed-job:${job}`,
        severity: RevenueActionSeverity.HIGH,
        type: RevenueActionType.FAILED_JOB,
        title: `The scheduled job "${job}" failed`,
        description:
          failed > 0
            ? `${failed} items were not processed. The others were.`
            : 'The job stopped before the end.',
        entityType: 'admin_job',
        entityId: id,
        suggestedAction: 'Run the job again in Automatic tasks',
        createdFromRule: 'failed-job',
        metadata: { job },
      }));
  }

  private async buildFailedPaymentActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const failedPayments = await this.prisma.payment.findMany({
      where: {
        tenantId,
        status: PaymentStatus.FAILED,
        invoice: {
          tenantId,
          status: InvoiceStatus.ISSUED,
          amountPaid: {
            lt: this.prisma.invoice.fields.amountDue,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        invoiceId: true,
        createdAt: true,
        invoice: {
          select: {
            id: true,
            customerId: true,
            invoiceNumber: true,
            amountDue: true,
            amountPaid: true,
            amountCredited: true,
            currency: true,
            dueAt: true,
          },
        },
      },
    });

    const latestFailedPaymentInvoiceIds = new Set<number>();
    const actions: RevenueActionResponseDto[] = [];

    for (const payment of failedPayments) {
      if (latestFailedPaymentInvoiceIds.has(payment.invoiceId)) {
        continue;
      }

      latestFailedPaymentInvoiceIds.add(payment.invoiceId);

      actions.push({
        key: `${RevenueActionsService.FAILED_PAYMENT_RULE}:invoice:${payment.invoice.id}`,
        severity: RevenueActionSeverity.MEDIUM,
        type: RevenueActionType.FAILED_PAYMENT,
        title: `Failed payment for ${payment.invoice.invoiceNumber}`,
        description: `${payment.invoice.invoiceNumber} has a failed payment and still has an outstanding balance.`,
        entityType: 'invoice',
        entityId: payment.invoice.id,
        amount: remainingAmount(payment.invoice),
        currency: payment.invoice.currency,
        suggestedAction: 'Review failed payment and follow up with customer',
        createdFromRule: RevenueActionsService.FAILED_PAYMENT_RULE,
        metadata: {
          invoiceId: payment.invoice.id,
          invoiceNumber: payment.invoice.invoiceNumber,
          latestFailedPaymentId: payment.id,
          failedAt: payment.createdAt.toISOString(),
          customerId: payment.invoice.customerId,
          dueAt: payment.invoice.dueAt.toISOString(),
        },
      });
    }

    return actions;
  }
}
