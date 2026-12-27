import { Injectable, Logger } from '@nestjs/common';
import {
  InvoiceStatus,
  PaymentStatus,
  SubscriptionStatus,
} from '@prisma/client';
import { TenantContext } from '../common/tenant/tenant.context';
import { CONFIRMED_REFUND, RESERVED_REFUND } from '../payments/refund-states';
import { PrismaService } from '../prisma.service';
import { LIVE_STATUSES } from '../subscriptions/live-statuses';
import { hasStarted } from '../subscriptions/subscription-trial';
import { getReportCurrency } from './report-currency';
import { getMrr } from './mrr';
import { AnalyticsSummaryDto } from './dto/analytics-summary.dto';

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {}

  async getSummary(asked?: string): Promise<AnalyticsSummaryDto> {
    const tenantId = this.tenantContext.getTenantId();
    const now = new Date();
    const monthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const nextMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
    );

    const { currency, currencies } = await getReportCurrency(
      this.prisma,
      tenantId,
      asked,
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
          currency,
          status: { not: InvoiceStatus.VOID },
        },
        _sum: {
          amountPaid: true,
        },
      }),
      this.prisma.invoice.aggregate({
        where: {
          tenantId,
          currency,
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
          currency,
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

    const reserved = await this.prisma.refund.aggregate({
      where: { tenantId, currency, ...RESERVED_REFUND },
      _sum: { amount: true },
    });
    // The money of a refund that is not confirmed is still here.
    const totalRevenuePaid =
      (collectedAmounts._sum.amountPaid ?? 0) + (reserved._sum.amount ?? 0);
    const revenueThisMonth = await this.getCollected(
      tenantId,
      currency,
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
    const {
      activeMrr = 0,
      pastDueMrr = 0,
      suspendedMrr = 0,
    } = mrr.find((each) => each.currency === currency) ?? {};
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
      currency,
      currencies,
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

  /** Payments received in a period, less the refunds confirmed in it. */
  private async getCollected(
    tenantId: number,
    currency: string,
    from: Date,
    to: Date,
  ): Promise<number> {
    const [payments, refunds, invoicesWithoutPayment] = await Promise.all([
      this.prisma.payment.aggregate({
        where: {
          tenantId,
          currency,
          status: PaymentStatus.SUCCESS,
          canceledAt: null,
          paidAt: { gte: from, lt: to },
        },
        _sum: { amount: true },
      }),
      this.prisma.refund.aggregate({
        where: {
          tenantId,
          currency,
          canceledAt: null,
          ...CONFIRMED_REFUND,
          refundedAt: { gte: from, lt: to },
        },
        _sum: { amount: true },
      }),
      // Marking an invoice as paid did not always record a payment.
      this.prisma.invoice.aggregate({
        where: {
          tenantId,
          currency,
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
