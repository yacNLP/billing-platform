import { Injectable, Logger } from '@nestjs/common';
import {
  InvoiceStatus,
  PaymentStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { LIVE_STATUSES } from '../subscriptions/live-statuses';
import { hasStarted } from '../subscriptions/subscription-trial';
import { getTenantCurrency } from '../tenant-settings/tenant-currency';
import { getMrr, type Mrr } from './mrr';
import { AnalyticsSummaryDto } from './dto/analytics-summary.dto';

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
      dueInvoiceAmounts,
      overdueInvoiceAmounts,
      failedPayments,
      successfulPayments,
      suspendedSubscriptions,
      upcomingSubscriptions,
      liveSubscriptions,
    ] = await this.prisma.$transaction([
      this.prisma.customer.count({
        where: { tenantId },
      }),
      this.prisma.subscription.count({
        where: {
          tenantId,
          status: SubscriptionStatus.ACTIVE,
          startDate: { lte: now },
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
          status: {
            in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE],
          },
        },
        _sum: {
          amountDue: true,
          amountPaid: true,
          amountCredited: true,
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
          amountCredited: true,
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
          canceledAt: null,
        },
      }),
      this.prisma.subscription.count({
        where: { tenantId, status: SubscriptionStatus.SUSPENDED },
      }),
      this.prisma.subscription.count({
        where: {
          tenantId,
          status: SubscriptionStatus.ACTIVE,
          startDate: { gt: now },
        },
      }),
      this.prisma.subscription.findMany({
        where: {
          tenantId,
          status: { in: LIVE_STATUSES },
        },
        select: {
          status: true,
          startDate: true,
          currencySnapshot: true,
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
    const revenueThisMonth = await this.getCollected(
      tenantId,
      monthStart,
      nextMonthStart,
    );
    const totalAmountDue = Math.max(
      0,
      (dueInvoiceAmounts._sum.amountDue ?? 0) -
        (dueInvoiceAmounts._sum.amountCredited ?? 0) -
        (dueInvoiceAmounts._sum.amountPaid ?? 0),
    );
    const overdueAmount = Math.max(
      0,
      (overdueInvoiceAmounts._sum.amountDue ?? 0) -
        (overdueInvoiceAmounts._sum.amountCredited ?? 0) -
        (overdueInvoiceAmounts._sum.amountPaid ?? 0),
    );
    const totalPayments = successfulPayments + failedPayments;
    const paymentSuccessRate =
      totalPayments > 0
        ? Math.round((successfulPayments / totalPayments) * 100)
        : 0;

    const mrr = await getMrr(this.prisma, tenantId, now);
    const sum = (field: Exclude<keyof Mrr, 'currency'>) =>
      mrr.reduce((total, item) => total + item[field], 0);
    const activeMrr = sum('activeMrr');
    const pastDueMrr = sum('pastDueMrr');
    const suspendedMrr = sum('suspendedMrr');
    const activeSubscriptionSnapshots = liveSubscriptions.filter(
      (item) =>
        item.status === SubscriptionStatus.ACTIVE && hasStarted(item, now),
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
      upcomingSubscriptions,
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
      currencies.add(await getTenantCurrency(this.prisma, tenantId));
    }

    return [...currencies].sort();
  }

  /** Payments received in a period, less the money given back. */
  private async getCollected(
    tenantId: number,
    from: Date,
    to: Date,
  ): Promise<number> {
    const [payments, refunds, invoicesWithoutPayment] = await Promise.all([
      this.prisma.payment.aggregate({
        where: {
          tenantId,
          status: PaymentStatus.SUCCESS,
          canceledAt: null,
          paidAt: { gte: from, lt: to },
        },
        _sum: { amount: true },
      }),
      this.prisma.refund.aggregate({
        where: {
          tenantId,
          canceledAt: null,
          refundedAt: { gte: from, lt: to },
        },
        _sum: { amount: true },
      }),
      // Marking an invoice as paid did not always record a payment.
      this.prisma.invoice.aggregate({
        where: {
          tenantId,
          status: InvoiceStatus.PAID,
          paidAt: { gte: from, lt: to },
          payments: { none: { status: PaymentStatus.SUCCESS } },
          refunds: { none: {} },
        },
        _sum: { amountPaid: true },
      }),
    ]);

    return (
      (payments._sum.amount ?? 0) -
      (refunds._sum.amount ?? 0) +
      (invoicesWithoutPayment._sum.amountPaid ?? 0)
    );
  }
}
