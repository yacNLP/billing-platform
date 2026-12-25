import { Injectable, Logger } from '@nestjs/common';
import {
  BillingInterval,
  InvoiceStatus,
  PaymentStatus,
  Subscription,
  SubscriptionStatus,
} from '@prisma/client';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { findReplacedSubscriptionIds } from '../subscriptions/replaced-subscriptions';
import { BILLED_STATUSES } from '../subscriptions/subscription-billing.service';
import { isTrialPeriod } from '../subscriptions/subscription-trial';
import { AnalyticsSummaryDto } from './dto/analytics-summary.dto';

type RecurringSubscription = Pick<
  Subscription,
  | 'status'
  | 'amountSnapshot'
  | 'intervalSnapshot'
  | 'intervalCountSnapshot'
  | 'currentPeriodEnd'
  | 'trialEnd'
>;

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {}

  async getSummary(): Promise<AnalyticsSummaryDto> {
    const tenantId = this.tenantContext.getTenantId();
    const now = new Date();
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const nextMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
    );

    this.logger.debug(`get analytics summary tenantId=${tenantId}`);

    const [
      totalCustomers,
      activeSubscriptions,
      pastDueSubscriptions,
      issuedInvoices,
      paidInvoices,
      overdueInvoices,
      collectedAmounts,
      paidInvoiceAmountsThisMonth,
      dueInvoiceAmounts,
      overdueInvoiceAmounts,
      failedPayments,
      successfulPayments,
      suspendedSubscriptions,
      liveSubscriptions,
    ] = await this.prisma.$transaction([
      this.prisma.customer.count({
        where: { tenantId },
      }),
      this.prisma.subscription.count({
        where: {
          tenantId,
          status: SubscriptionStatus.ACTIVE,
        },
      }),
      this.prisma.subscription.count({
        where: {
          tenantId,
          status: SubscriptionStatus.PAST_DUE,
        },
      }),
      this.prisma.invoice.count({
        where: {
          tenantId,
          status: InvoiceStatus.ISSUED,
        },
      }),
      this.prisma.invoice.count({
        where: {
          tenantId,
          status: InvoiceStatus.PAID,
        },
      }),
      this.prisma.invoice.count({
        where: {
          tenantId,
          status: InvoiceStatus.OVERDUE,
        },
      }),
      this.prisma.invoice.aggregate({
        where: {
          tenantId,
          status: { not: InvoiceStatus.VOID },
        },
        _sum: {
          amountPaid: true,
        },
      }),
      this.prisma.invoice.aggregate({
        where: {
          tenantId,
          status: InvoiceStatus.PAID,
          paidAt: {
            gte: monthStart,
            lt: nextMonthStart,
          },
        },
        _sum: {
          amountPaid: true,
        },
      }),
      this.prisma.invoice.aggregate({
        where: {
          tenantId,
          status: {
            in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE],
          },
        },
        _sum: {
          amountDue: true,
          amountPaid: true,
        },
      }),
      this.prisma.invoice.aggregate({
        where: {
          tenantId,
          status: InvoiceStatus.OVERDUE,
        },
        _sum: {
          amountDue: true,
          amountPaid: true,
        },
      }),
      this.prisma.payment.count({
        where: {
          tenantId,
          status: PaymentStatus.FAILED,
        },
      }),
      this.prisma.payment.count({
        where: {
          tenantId,
          status: PaymentStatus.SUCCESS,
        },
      }),
      this.prisma.subscription.count({
        where: { tenantId, status: SubscriptionStatus.SUSPENDED },
      }),
      this.prisma.subscription.findMany({
        where: {
          tenantId,
          status: { in: [...BILLED_STATUSES, SubscriptionStatus.SUSPENDED] },
        },
        select: {
          id: true,
          status: true,
          amountSnapshot: true,
          intervalSnapshot: true,
          intervalCountSnapshot: true,
          currencySnapshot: true,
          currentPeriodEnd: true,
          trialEnd: true,
          planId: true,
          plan: {
            select: {
              code: true,
              name: true,
            },
          },
        },
      }),
    ]);

    const totalRevenuePaid = collectedAmounts._sum.amountPaid ?? 0;
    const revenueThisMonth = paidInvoiceAmountsThisMonth._sum.amountPaid ?? 0;
    const totalAmountDue = Math.max(
      0,
      (dueInvoiceAmounts._sum.amountDue ?? 0) -
        (dueInvoiceAmounts._sum.amountPaid ?? 0),
    );
    const overdueAmount = Math.max(
      0,
      (overdueInvoiceAmounts._sum.amountDue ?? 0) -
        (overdueInvoiceAmounts._sum.amountPaid ?? 0),
    );
    const totalPayments = successfulPayments + failedPayments;
    const paymentSuccessRate =
      totalPayments > 0
        ? Math.round((successfulPayments / totalPayments) * 100)
        : 0;

    const replacedIds = new Set(
      await findReplacedSubscriptionIds(this.prisma, tenantId),
    );
    const billable = liveSubscriptions.filter(({ id }) => !replacedIds.has(id));
    const activeMrr = this.sumMrr(billable, SubscriptionStatus.ACTIVE);
    const pastDueMrr = this.sumMrr(billable, SubscriptionStatus.PAST_DUE);
    const suspendedMrr = this.sumMrr(billable, SubscriptionStatus.SUSPENDED);
    const activeSubscriptionSnapshots = liveSubscriptions.filter(
      ({ status }) => status === SubscriptionStatus.ACTIVE,
    );
    const subscriptionsByPlanMap = new Map<
      number,
      {
        planId: number;
        planCode: string;
        planName: string;
        activeSubscriptions: number;
      }
    >();

    for (const subscription of activeSubscriptionSnapshots) {
      const existing = subscriptionsByPlanMap.get(subscription.planId);

      if (existing) {
        existing.activeSubscriptions += 1;
        continue;
      }

      subscriptionsByPlanMap.set(subscription.planId, {
        planId: subscription.planId,
        planCode: subscription.plan.code,
        planName: subscription.plan.name,
        activeSubscriptions: 1,
      });
    }

    const subscriptionsByPlan = [...subscriptionsByPlanMap.values()].sort(
      (a, b) => b.activeSubscriptions - a.activeSubscriptions,
    );

    return {
      currencies: await this.getCurrencies(
        tenantId,
        liveSubscriptions.map(({ currencySnapshot }) => currencySnapshot),
      ),
      totalCustomers,
      activeSubscriptions,
      pastDueSubscriptions,
      suspendedSubscriptions,
      issuedInvoices,
      paidInvoices,
      overdueInvoices,
      totalRevenuePaid,
      revenueThisMonth,
      totalAmountDue,
      overdueAmount,
      failedPayments,
      successfulPayments,
      paymentSuccessRate,
      // The service is maintained, and billed, during a late payment.
      estimatedMrr: activeMrr + pastDueMrr,
      activeMrr,
      pastDueMrr,
      suspendedMrr,
      subscriptionsByPlan,
    };
  }

  /**
   * The amounts are not converted, so they are only meaningful when there is a
   * single currency.
   */
  private async getCurrencies(
    tenantId: number,
    subscribed: string[],
  ): Promise<string[]> {
    const invoiced = await this.prisma.invoice.findMany({
      where: { tenantId, status: { not: InvoiceStatus.VOID } },
      distinct: ['currency'],
      select: { currency: true },
    });
    const currencies = new Set([
      ...subscribed,
      ...invoiced.map(({ currency }) => currency),
    ]);

    if (currencies.size === 0) {
      const settings = await this.prisma.tenantSettings.findUnique({
        where: { tenantId },
        select: { defaultCurrency: true },
      });
      currencies.add(settings?.defaultCurrency ?? 'EUR');
    }

    return [...currencies].sort();
  }

  private sumMrr(
    subscriptions: RecurringSubscription[],
    status: SubscriptionStatus,
  ): number {
    return Math.round(
      subscriptions
        // A free trial is not recurring revenue yet.
        .filter((item) => item.status === status && !isTrialPeriod(item))
        .reduce(
          (sum, item) =>
            sum +
            this.toMonthlyRecurringRevenue(
              item.amountSnapshot,
              item.intervalSnapshot,
              item.intervalCountSnapshot,
            ),
          0,
        ),
    );
  }

  private toMonthlyRecurringRevenue(
    amount: number,
    interval: BillingInterval,
    intervalCount: number,
  ): number {
    const safeIntervalCount = Math.max(intervalCount, 1);

    switch (interval) {
      case BillingInterval.DAY:
        return (amount * (365 / 12)) / safeIntervalCount;
      case BillingInterval.WEEK:
        return (amount * (52 / 12)) / safeIntervalCount;
      case BillingInterval.MONTH:
        return amount / safeIntervalCount;
      case BillingInterval.YEAR:
        return amount / (12 * safeIntervalCount);
      default:
        return 0;
    }
  }
}
