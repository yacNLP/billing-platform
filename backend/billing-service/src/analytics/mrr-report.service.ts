import { Injectable } from '@nestjs/common';
import { TenantContext } from '../common/tenant/tenant.context';
import { readInBatches } from '../common/read-in-batches';
import { PrismaService } from '../prisma.service';
import type { PeriodQueryDto } from './dto/reports.dto';
import {
  addMonths,
  assertPeriod,
  type Month,
  monthsBetween,
  startOfMonth,
} from './months';
import {
  type Contract,
  type CustomerMovements,
  customerMovements,
  merge,
  type MrrMovements,
  mrrMovements,
} from './mrr-movements';
import { getReportCurrency, type ReportCurrency } from './report-currency';
import { hasKnownDates, HISTORY, stateAt } from './subscription-history';

export type MrrMonth = MrrMovements &
  CustomerMovements & {
    month: Month;
    /** Not over: its end is now. */
    isCurrent: boolean;
  };

export type MrrReport = ReportCurrency & {
  months: MrrMonth[];
  /** Older subscriptions whose dates are not known, so left out. */
  undatedSubscriptions: number;
};

/**
 * The MRR of each month and what made it move, computed again from the
 * subscriptions: nothing is estimated, and a date recorded late corrects the
 * past.
 */
@Injectable()
export class MrrReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {}

  async getReport(query: PeriodQueryDto): Promise<MrrReport> {
    const tenantId = this.tenantContext.getTenantId();
    const now = new Date();
    const months = monthsBetween(query, now);
    assertPeriod(months, now);
    const found = await getReportCurrency(
      this.prisma,
      tenantId,
      query.currency,
    );
    // A subscription that starts, or ends, on the first at midnight belongs to
    // the month that starts.
    const dates = [...months, addMonths(months[months.length - 1], 1)].map(
      (month) =>
        new Date(Math.min(startOfMonth(month).getTime() - 1, now.getTime())),
    );
    const contracts = dates.map(() => new Map<string, Contract['before']>());
    const customerIds = new Map<string, number>();
    let undatedSubscriptions = 0;

    for await (const subscription of readInBatches((id, take) =>
      this.prisma.subscription.findMany({
        where: {
          tenantId,
          currencySnapshot: found.currency,
          id: { gt: id },
        },
        select: { id: true, ...HISTORY },
        orderBy: { id: 'asc' },
        take,
      }),
    )) {
      if (!hasKnownDates(subscription)) {
        undatedSubscriptions += 1;
        continue;
      }

      const key = `${subscription.customerId}:${subscription.productId}`;
      customerIds.set(key, subscription.customerId);
      dates.forEach((date, index) => {
        const states = contracts[index];
        states.set(key, merge(states.get(key), stateAt(subscription, date)));
      });
    }

    return {
      ...found,
      months: months.map((month, index) => {
        const moved = [...customerIds].map(([key, customerId]) => ({
          customerId,
          before: contracts[index].get(key)!,
          after: contracts[index + 1].get(key)!,
        }));

        return {
          month,
          isCurrent: startOfMonth(addMonths(month, 1)) > now,
          ...mrrMovements(moved),
          ...customerMovements(moved),
        };
      }),
      undatedSubscriptions,
    };
  }
}
