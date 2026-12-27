import { Injectable } from '@nestjs/common';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import type { PeriodQueryDto } from './dto/reports.dto';
import {
  addMonths,
  assertPeriod,
  type Month,
  monthsBetween,
  startOfMonth,
} from './months';
import { getReportCurrency, type ReportCurrency } from './report-currency';

export type RevenueMonth = {
  month: Month;
  invoices: number;
  creditNotes: number;
  /** By date of issue, without VAT. */
  invoiced: number;
  credited: number;
  /** invoiced - credited */
  revenue: number;
  /** The VAT of the invoices, less the one of the credit notes. */
  tax: number;
  /** By date of payment, VAT included. */
  received: number;
  refunded: number;
  /** received - refunded */
  collected: number;
};

export type RevenueReport = ReportCurrency & { months: RevenueMonth[] };

type Amounts = Omit<RevenueMonth, 'month' | 'revenue' | 'collected'>;

const NOTHING: Amounts = {
  invoices: 0,
  creditNotes: 0,
  invoiced: 0,
  credited: 0,
  tax: 0,
  received: 0,
  refunded: 0,
};

/** What was billed and what was collected, month by month. */
@Injectable()
export class RevenueReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {}

  async getReport(query: PeriodQueryDto): Promise<RevenueReport> {
    const tenantId = this.tenantContext.getTenantId();
    const now = new Date();
    const months = monthsBetween(query, now);
    assertPeriod(months, now);
    const found = await getReportCurrency(
      this.prisma,
      tenantId,
      query.currency,
    );
    const from = startOfMonth(months[0]);
    const to = startOfMonth(addMonths(months[months.length - 1], 1));
    const { currency } = found;
    // An invoice voided by an older version has no credit note: it counts for
    // nothing. One marked as paid may have no payment: its amount is known. A
    // refund counts once it is confirmed (see refund-states.ts).
    const rows = await this.prisma.$queryRaw<
      ({ month: Month } & { [Key in keyof Amounts]: bigint })[]
    >`
      SELECT to_char(m."date", 'YYYY-MM') AS month,
        sum(m."invoices")::bigint AS invoices,
        sum(m."creditNotes")::bigint AS "creditNotes",
        sum(m."invoiced")::bigint AS invoiced,
        sum(m."credited")::bigint AS credited,
        sum(m."tax")::bigint AS tax,
        sum(m."received")::bigint AS received,
        sum(m."refunded")::bigint AS refunded
      FROM (
        SELECT i."issuedAt" AS date, 1 AS invoices, 0 AS "creditNotes",
          COALESCE(i."amountExclTax", i."amountDue") AS invoiced, 0 AS credited,
          COALESCE(i."amountTax", 0) AS tax, 0 AS received, 0 AS refunded
        FROM "Invoice" i
        WHERE i."tenantId" = ${tenantId} AND i."currency" = ${currency}
          AND i."issuedAt" >= ${from} AND i."issuedAt" < ${to}
          AND (i."status" <> 'VOID' OR i."amountCredited" > 0)
        UNION ALL
        SELECT c."issuedAt", 0, 1, 0, COALESCE(c."amountExclTax", c."amount"),
          -COALESCE(c."amountTax", 0), 0, 0
        FROM "CreditNote" c
        WHERE c."tenantId" = ${tenantId} AND c."currency" = ${currency}
          AND c."issuedAt" >= ${from} AND c."issuedAt" < ${to}
        UNION ALL
        SELECT p."paidAt", 0, 0, 0, 0, 0, p."amount", 0
        FROM "Payment" p
        WHERE p."tenantId" = ${tenantId} AND p."currency" = ${currency}
          AND p."status" = 'SUCCESS' AND p."canceledAt" IS NULL
          AND p."paidAt" >= ${from} AND p."paidAt" < ${to}
        UNION ALL
        SELECT r."refundedAt", 0, 0, 0, 0, 0, 0, r."amount"
        FROM "Refund" r
        WHERE r."tenantId" = ${tenantId} AND r."currency" = ${currency}
          AND r."canceledAt" IS NULL
          AND r."onlineStatus" IS DISTINCT FROM 'PENDING'
          AND r."refundedAt" >= ${from} AND r."refundedAt" < ${to}
        UNION ALL
        SELECT i."paidAt", 0, 0, 0, 0, 0, i."amountPaid", 0
        FROM "Invoice" i
        WHERE i."tenantId" = ${tenantId} AND i."currency" = ${currency}
          AND i."status" = 'PAID'
          AND i."paidAt" >= ${from} AND i."paidAt" < ${to}
          AND NOT EXISTS (
            SELECT 1 FROM "Payment" p
            WHERE p."invoiceId" = i."id" AND p."status" = 'SUCCESS'
          )
          AND NOT EXISTS (SELECT 1 FROM "Refund" r WHERE r."invoiceId" = i."id")
      ) m
      GROUP BY 1`;
    const byMonth = new Map(rows.map(({ month, ...sums }) => [month, sums]));

    return {
      ...found,
      months: months.map((month) => {
        const sums = byMonth.get(month);
        const amounts = sums
          ? (Object.fromEntries(
              Object.entries(sums).map(([key, sum]) => [key, Number(sum)]),
            ) as Amounts)
          : NOTHING;

        return {
          month,
          ...amounts,
          revenue: amounts.invoiced - amounts.credited,
          collected: amounts.received - amounts.refunded,
        };
      }),
    };
  }
}
