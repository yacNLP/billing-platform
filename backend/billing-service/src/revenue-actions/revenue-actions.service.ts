import { Injectable } from '@nestjs/common';
import {
  InvoiceStatus,
  PaymentStatus,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import { Paginated } from '../common/dto/paginated.type';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { findReplacedSubscriptionIds } from '../subscriptions/replaced-subscriptions';
import { SubscriptionBillingService } from '../subscriptions/subscription-billing.service';
import { RevenueActionResponseDto } from './dto/revenue-action-response.dto';
import { RevenueActionsQueryDto } from './dto/revenue-actions-query.dto';
import { RevenueActionSeverity } from './revenue-action-severity.enum';
import { RevenueActionType } from './revenue-action-type.enum';

const DAY_MS = 24 * 60 * 60 * 1000;

/** From this delay, a late payment calls for a decision on the service. */
const SUSPENSION_DECISION_DAYS = 15;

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
        types: [RevenueActionType.BILLING_CATCH_UP],
        severity: RevenueActionSeverity.HIGH,
        build: () => this.buildCatchUpActions(),
      },
      {
        types: [RevenueActionType.FAILED_PAYMENT],
        severity: RevenueActionSeverity.MEDIUM,
        build: () => this.buildFailedPaymentActions(tenantId),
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
        currency: true,
        dueAt: true,
      },
    });

    return invoices.map(
      (invoice): RevenueActionResponseDto => ({
        key: `${RevenueActionsService.OVERDUE_INVOICE_RULE}:invoice:${invoice.id}`,
        severity: RevenueActionSeverity.HIGH,
        type: RevenueActionType.OVERDUE_INVOICE,
        title: `Overdue invoice ${invoice.invoiceNumber}`,
        description: `${invoice.invoiceNumber} is overdue and still has an outstanding balance.`,
        entityType: 'invoice',
        entityId: invoice.id,
        amount: invoice.amountDue - invoice.amountPaid,
        currency: invoice.currency,
        suggestedAction: 'Review invoice and collect payment',
        createdFromRule: RevenueActionsService.OVERDUE_INVOICE_RULE,
        metadata: {
          invoiceNumber: invoice.invoiceNumber,
          customerId: invoice.customerId,
          subscriptionId: invoice.subscriptionId,
          dueAt: invoice.dueAt.toISOString(),
        },
      }),
    );
  }

  /** One action per subscription: the most useful one for its situation. */
  private async buildPastDueSubscriptionActions(
    tenantId: number,
  ): Promise<RevenueActionResponseDto[]> {
    const replacedIds = new Set(
      await findReplacedSubscriptionIds(this.prisma, tenantId),
    );
    const subscriptions = await this.prisma.subscription.findMany({
      where: {
        tenantId,
        OR: [
          { status: SubscriptionStatus.PAST_DUE },
          { id: { in: [...replacedIds] } },
        ],
      },
      orderBy: [{ currentPeriodEnd: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        customerId: true,
        planId: true,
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

      if (replacedIds.has(subscription.id)) {
        return {
          ...action,
          key: `replaced-subscription:subscription:${subscription.id}`,
          type: RevenueActionType.REPLACED_SUBSCRIPTION,
          title: `Subscription #${subscription.id} was replaced`,
          description: `The customer has a newer subscription. Subscription #${subscription.id} is no longer billed, and its debt stays due.`,
          suggestedAction: 'Cancel the replaced subscription',
          createdFromRule: 'replaced-subscription',
        };
      }

      if (daysOverdue >= SUSPENSION_DECISION_DAYS) {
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
        NOT: {
          id: { in: await findReplacedSubscriptionIds(this.prisma, tenantId) },
        },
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

  private async buildCatchUpActions(): Promise<RevenueActionResponseDto[]> {
    const { items } = await this.subscriptionBilling.previewRenewals();

    return items
      .filter(({ isCatchUp }) => isCatchUp)
      .map(
        ({
          subscriptionId,
          customerId,
          invoices,
        }): RevenueActionResponseDto => ({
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
            'Review the renewal preview in Admin Jobs, then confirm the catch-up',
          createdFromRule: 'billing-catch-up',
          metadata: { customerId, invoices: invoices.length },
        }),
      );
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
        amount: payment.invoice.amountDue - payment.invoice.amountPaid,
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
