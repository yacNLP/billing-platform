import { Injectable } from '@nestjs/common';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import type { AgingQueryDto } from './dto/reports.dto';
import { getReportCurrency, type ReportCurrency } from './report-currency';

/** What is still due, by days after the due date. VAT included. */
export type AgingAmounts = {
  notDue: number;
  days1To30: number;
  days31To60: number;
  days61To90: number;
  over90: number;
  total: number;
};

export type AgingReport = ReportCurrency & {
  asOf: Date;
  invoices: number;
  totals: AgingAmounts;
  /** The one who owes the most late money first. */
  customers: (AgingAmounts & {
    id: number;
    name: string;
    email: string;
    invoices: number;
  })[];
  totalCustomers: number;
  page: number;
  pageSize: number;
};

type Row = { [Key in keyof AgingAmounts]: bigint } & {
  customerId: number | null;
  name: string | null;
  email: string | null;
  invoices: bigint;
  customers: bigint;
};

/** The unpaid invoices by age, to know which ones to claim first. */
@Injectable()
export class AgingReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {}

  async getReport({
    currency: asked,
    page = 1,
    pageSize = 20,
  }: AgingQueryDto): Promise<AgingReport> {
    const tenantId = this.tenantContext.getTenantId();
    const found = await getReportCurrency(this.prisma, tenantId, asked);
    const asOf = new Date();
    // The whole company is the row without a customer.
    const rows = await this.prisma.$queryRaw<Row[]>`
      WITH due AS (
        SELECT i."customerId",
          i."amountDue" - i."amountCredited" - i."amountPaid" AS amount,
          EXTRACT(EPOCH FROM ${asOf}::timestamp - i."dueAt") / 86400 AS late
        FROM "Invoice" i
        WHERE i."tenantId" = ${tenantId} AND i."currency" = ${found.currency}
          AND i."status" IN ('ISSUED', 'OVERDUE')
          AND i."amountDue" > i."amountCredited" + i."amountPaid"
      ), sums AS (
        SELECT "customerId",
          count(*) AS invoices,
          count(DISTINCT "customerId") AS customers,
          COALESCE(sum(amount) FILTER (WHERE late <= 0), 0)::bigint AS "notDue",
          COALESCE(sum(amount) FILTER (WHERE late > 0 AND late <= 30), 0)::bigint
            AS "days1To30",
          COALESCE(sum(amount) FILTER (WHERE late > 30 AND late <= 60), 0)::bigint
            AS "days31To60",
          COALESCE(sum(amount) FILTER (WHERE late > 60 AND late <= 90), 0)::bigint
            AS "days61To90",
          COALESCE(sum(amount) FILTER (WHERE late > 90), 0)::bigint AS over90,
          COALESCE(sum(amount), 0)::bigint AS total
        FROM due
        GROUP BY GROUPING SETS (("customerId"), ())
      ), ranked AS (
        SELECT *, row_number() OVER (
          ORDER BY "customerId" IS NOT NULL, total - "notDue" DESC, total DESC,
            "customerId"
        ) - 1 AS rank
        FROM sums
      )
      SELECT r.*, c."name", c."email"
      FROM ranked r LEFT JOIN "Customer" c ON c."id" = r."customerId"
      WHERE r.rank = 0
        OR (r.rank > ${(page - 1) * pageSize} AND r.rank <= ${page * pageSize})
      ORDER BY r.rank`;
    const [all, ...customers] = rows;

    return {
      ...found,
      asOf,
      invoices: Number(all.invoices),
      totals: amountsOf(all),
      customers: customers.map((row) => ({
        id: row.customerId ?? 0,
        name: row.name ?? '',
        email: row.email ?? '',
        invoices: Number(row.invoices),
        ...amountsOf(row),
      })),
      totalCustomers: Number(all.customers),
      page,
      pageSize,
    };
  }
}

function amountsOf(row: Row): AgingAmounts {
  return {
    notDue: Number(row.notDue),
    days1To30: Number(row.days1To30),
    days31To60: Number(row.days31To60),
    days61To90: Number(row.days61To90),
    over90: Number(row.over90),
    total: Number(row.total),
  };
}
