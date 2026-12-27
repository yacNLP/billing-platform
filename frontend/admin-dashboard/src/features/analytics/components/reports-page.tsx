"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { BarChart } from "@/components/admin/bar-chart";
import { DataTable } from "@/components/admin/data-table";
import { FormError } from "@/components/admin/form-field";
import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { SectionCard } from "@/components/admin/section-card";
import {
  useGetAgingReportQuery,
  useGetMrrReportQuery,
  useGetRevenueReportQuery,
} from "@/features/analytics/analytics-api";
import { CurrencySelect } from "@/features/analytics/components/currency-select";
import type {
  AgingAmounts,
  MrrMonth,
  MrrReport,
  RevenueReport,
} from "@/features/analytics/types";

const PERIODS = ["6", "12", "24", "36"];
const BLUE = "#257de0";
const ORANGE = "#f47230";
const PAGE_SIZE = 10;

const AGES: [Exclude<keyof AgingAmounts, "total">, MessageKey][] = [
  ["notDue", "Not due yet"],
  ["days1To30", "1 to 30 days late"],
  ["days31To60", "31 to 60 days late"],
  ["days61To90", "61 to 90 days late"],
  ["over90", "More than 90 days late"],
];

export function ReportsPage() {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const asked = searchParams.get("months") ?? "";
  const months = PERIODS.includes(asked) ? asked : "12";
  const currency = searchParams.get("currency") ?? undefined;
  const query = { from: firstMonth(Number(months)), currency };
  const options = { refetchOnMountOrArgChange: true };
  const mrr = useGetMrrReportQuery(query, options);
  const revenue = useGetRevenueReportQuery(query, options);

  function setFilter(name: string, value: string) {
    const next = new URLSearchParams(searchParams.toString());
    next.set(name, value);
    router.replace(`${pathname}?${next}`, { scroll: false });
  }

  return (
    <main className="space-y-8 pb-8 pt-2">
      <PageHeader
        description={t(
          "How the recurring revenue, the customers and the unpaid invoices evolve. Every figure is computed from your subscriptions, invoices and payments.",
        )}
        eyebrow={t("Analytics")}
        title={t("Reports")}
      />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          {t("Period")}
          <select
            className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-950"
            onChange={(event) => setFilter("months", event.target.value)}
            value={months}
          >
            {PERIODS.map((count) => (
              <option key={count} value={count}>
                {t("Last {count} months", { count })}
              </option>
            ))}
          </select>
        </label>
        <CurrencySelect
          onChange={(value) => setFilter("currency", value)}
          report={mrr.data}
        />
      </div>

      {mrr.data && revenue.data ? (
        <>
          <KeyFigures mrr={mrr.data} revenue={revenue.data} />
          <MrrSection isStale={mrr.isFetching} report={mrr.data} />
          <RevenueSection isStale={revenue.isFetching} report={revenue.data} />
        </>
      ) : mrr.error || revenue.error ? (
        <FormError message={t("Unable to load the reports.")} />
      ) : (
        <p className="text-sm text-slate-600">{t("Loading the reports...")}</p>
      )}

      <AgingSection currency={currency} key={currency} />
    </main>
  );
}

function KeyFigures({
  mrr,
  revenue,
}: {
  mrr: MrrReport;
  revenue: RevenueReport;
}) {
  const { formatMoney, formatNumber, formatPercent, t } = useI18n();
  const last = mrr.months[mrr.months.length - 1];
  const sum = (read: (month: MrrMonth) => number) =>
    mrr.months.reduce((total, month) => total + read(month), 0);
  const churn = ratio(
    sum((month) => month.lostCustomers),
    sum((month) => month.startCustomers),
  );
  const figures = [
    {
      label: t("MRR today"),
      value: formatMoney(last.endMrr, mrr.currency),
      note: t("{amount} at the start of the period", {
        amount: formatMoney(mrr.months[0].startMrr, mrr.currency),
      }),
    },
    {
      label: t("Paying customers"),
      value: formatNumber(last.endCustomers),
      note: t("{count} at the start of the period", {
        count: formatNumber(mrr.months[0].startCustomers),
      }),
    },
    {
      label: t("Monthly churn"),
      value: churn === null ? "–" : formatPercent(churn),
      note: t("Customers lost each month, on average"),
    },
    {
      label: t("Revenue excl. VAT"),
      value: formatMoney(
        revenue.months.reduce((total, month) => total + month.revenue, 0),
        revenue.currency,
      ),
      note: t("Invoices less credit notes, over the period"),
    },
  ];

  return (
    <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {figures.map(({ label, note, value }) => (
        <div
          className="rounded-[1.5rem] border border-[var(--color-border)] bg-white/90 p-5"
          key={label}
        >
          <dt className="text-sm font-medium text-slate-600">{label}</dt>
          <dd className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
            {value}
            <span className="mt-2 block text-xs font-normal tracking-normal text-slate-600">
              {note}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function MrrSection({
  isStale,
  report: { currency, months, undatedSubscriptions },
}: {
  isStale: boolean;
  report: MrrReport;
}) {
  const i18n = useI18n();
  const { formatCompactMoney, formatMoney, formatMonth, formatNumber, t } =
    i18n;
  const money = (value: number) => formatMoney(value, currency);
  const change = (value: number, sign: "+" | "−") =>
    value === 0 ? "–" : `${sign}${money(value)}`;
  const percent = (value: number | null) =>
    value === null ? "–" : i18n.formatPercent(value);
  const nameOf = ({ isCurrent, month }: MrrMonth) =>
    isCurrent
      ? t("{month} (in progress)", { month: formatMonth(month) })
      : formatMonth(month);
  const latestFirst = [...months].reverse();

  return (
    <>
      <SectionCard
        description={t(
          "What the active and past due subscriptions bill each month, without VAT, at the end of each month. Discounts count, trials and suspended subscriptions do not.",
        )}
        isStale={isStale}
        title={t("Monthly recurring revenue")}
      >
        <BarChart
          categories={months.map(({ month }) => formatMonth(month))}
          formatAxis={(value) => formatCompactMoney(value, currency)}
          formatValue={money}
          label={t("MRR at the end of each month")}
          series={[
            {
              color: BLUE,
              label: t("MRR"),
              values: months.map(({ endMrr }) => endMrr),
            },
          ]}
        />
        <DataTable
          caption={t("What made the MRR move")}
          columns={[
            { label: t("Month") },
            ...(
              [
                "Start of month",
                "New contracts",
                "Resumptions",
                "Increases",
                "Decreases",
                "Suspensions",
                "Lost contracts",
                "End of month",
              ] as const
            ).map((label) => ({ label: t(label), isNumber: true })),
          ]}
          rows={latestFirst.map((month) => ({
            key: month.month,
            cells: [
              nameOf(month),
              money(month.startMrr),
              change(month.newMrr, "+"),
              change(month.resumedMrr, "+"),
              change(month.expansionMrr, "+"),
              change(month.contractionMrr, "−"),
              change(month.suspendedMrr, "−"),
              change(month.churnedMrr, "−"),
              money(month.endMrr),
            ],
          }))}
        />
        {undatedSubscriptions > 0 ? (
          <p className="text-sm leading-6 text-slate-600">
            {t(
              "{count} older subscription is left out: the date of its end was not recorded.|{count} older subscriptions are left out: the date of their end was not recorded.",
              { count: undatedSubscriptions },
            )}
          </p>
        ) : null}
      </SectionCard>

      <SectionCard
        description={t(
          "A customer is lost when no paid subscription is left. A suspension is not a loss. Revenue retention is what the customers of the start of the month still bring, increases included.",
        )}
        isStale={isStale}
        title={t("Customers and retention")}
      >
        <DataTable
          caption={t("Customers and retention")}
          columns={[
            { label: t("Month") },
            ...(
              [
                "Start of month",
                "New customers",
                "Resumptions",
                "Suspensions",
                "Lost customers",
                "End of month",
                "Churn",
                "Customer retention",
                "Revenue retention",
              ] as const
            ).map((label) => ({ label: t(label), isNumber: true })),
          ]}
          rows={latestFirst.map((month) => {
            const churn = ratio(month.lostCustomers, month.startCustomers);

            return {
              key: month.month,
              cells: [
                nameOf(month),
                formatNumber(month.startCustomers),
                formatNumber(month.newCustomers),
                formatNumber(month.resumedCustomers),
                formatNumber(month.suspendedCustomers),
                formatNumber(month.lostCustomers),
                formatNumber(month.endCustomers),
                percent(churn),
                percent(churn === null ? null : 100 - churn),
                percent(
                  ratio(
                    month.startMrr +
                      month.expansionMrr -
                      month.contractionMrr -
                      month.suspendedMrr -
                      month.churnedMrr,
                    month.startMrr,
                  ),
                ),
              ],
            };
          })}
        />
      </SectionCard>
    </>
  );
}

function RevenueSection({
  isStale,
  report: { currency, months },
}: {
  isStale: boolean;
  report: RevenueReport;
}) {
  const { formatCompactMoney, formatMoney, formatMonth, formatNumber, t } =
    useI18n();
  const money = (value: number) => formatMoney(value, currency);
  const names = months.map(({ month }) => formatMonth(month));
  const sum = (read: (month: RevenueReport["months"][number]) => number) =>
    months.reduce((total, month) => total + read(month), 0);
  const columns = [
    { label: t("Invoices"), read: "invoices" },
    { label: t("Invoiced excl. VAT"), read: "invoiced" },
    { label: t("Credit notes excl. VAT"), read: "credited" },
    { label: t("Revenue excl. VAT"), read: "revenue" },
    { label: t("VAT"), read: "tax" },
    { label: t("Payments"), read: "received" },
    { label: t("Refunds"), read: "refunded" },
    { label: t("Collected incl. VAT"), read: "collected" },
  ] as const;
  const cell = (read: (typeof columns)[number]["read"], value: number) =>
    read === "invoices" ? formatNumber(value) : money(value);

  return (
    <SectionCard
      description={t(
        "What was billed counts on the day of issue, without VAT. What was collected counts on the day of payment, VAT included: the two differ, even when everything is paid.",
      )}
      isStale={isStale}
      title={t("Billed and collected")}
    >
      <BarChart
        categories={names}
        formatAxis={(value) => formatCompactMoney(value, currency)}
        formatValue={money}
        label={t("Billed and collected each month")}
        series={[
          {
            color: BLUE,
            label: t("Revenue excl. VAT"),
            values: months.map(({ revenue }) => revenue),
          },
          {
            color: ORANGE,
            label: t("Collected incl. VAT"),
            values: months.map(({ collected }) => collected),
          },
        ]}
      />
      <DataTable
        caption={t("Billed and collected each month")}
        columns={[
          { label: t("Month") },
          ...columns.map(({ label }) => ({ label, isNumber: true })),
        ]}
        footer={[
          t("Total"),
          ...columns.map(({ read }) =>
            cell(
              read,
              sum((month) => month[read]),
            ),
          ),
        ]}
        rows={[...months].reverse().map((month) => ({
          key: month.month,
          cells: [
            formatMonth(month.month),
            ...columns.map(({ read }) => cell(read, month[read])),
          ],
        }))}
      />
    </SectionCard>
  );
}

function AgingSection({ currency }: { currency: string | undefined }) {
  const { formatMoney, formatNumber, formatPercent, t } = useI18n();
  const [page, setPage] = useState(1);
  const { data, error, isFetching } = useGetAgingReportQuery(
    { currency, page, pageSize: PAGE_SIZE },
    { refetchOnMountOrArgChange: true },
  );

  if (!data) {
    return error ? (
      <FormError message={t("Unable to load the unpaid invoices.")} />
    ) : null;
  }

  const { totals } = data;
  const money = (value: number) => formatMoney(value, data.currency);

  return (
    <SectionCard
      description={t(
        "What the customers still owe today, VAT included, by days after the due date. The period above does not change it.",
      )}
      isStale={isFetching}
      title={t("Unpaid invoices by age")}
    >
      {totals.total === 0 ? (
        <p className="text-sm text-slate-600">{t("Nothing is due.")}</p>
      ) : (
        <>
          <ul className="space-y-3">
            {AGES.map(([age, label]) => {
              const share = (totals[age] / totals.total) * 100;

              return (
                <li key={age}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                    <span className="text-slate-700">{t(label)}</span>
                    <span className="font-semibold tabular-nums text-slate-950">
                      {money(totals[age])}{" "}
                      <span className="font-normal text-slate-600">
                        ({formatPercent(Math.round(share))})
                      </span>
                    </span>
                  </div>
                  <div
                    aria-hidden="true"
                    className="mt-1 h-3 border-l border-[#c2c2c2]"
                  >
                    <div
                      className="h-3 rounded-r-[4px]"
                      style={{ backgroundColor: BLUE, width: `${share}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <DataTable
            caption={t("Unpaid invoices by customer")}
            columns={[
              { label: t("Customer") },
              { label: t("Invoices"), isNumber: true },
              ...AGES.map(([, label]) => ({ label: t(label), isNumber: true })),
              { label: t("Total"), isNumber: true },
            ]}
            footer={[
              t("All customers"),
              formatNumber(data.invoices),
              ...AGES.map(([age]) => money(totals[age])),
              money(totals.total),
            ]}
            rows={data.customers.map((customer) => ({
              key: customer.id,
              cells: [
                <Link
                  className="text-[var(--color-accent)] underline-offset-2 hover:underline"
                  href={`/customers/${customer.id}`}
                  key={customer.id}
                >
                  {customer.name}
                </Link>,
                formatNumber(customer.invoices),
                ...AGES.map(([age]) =>
                  customer[age] === 0 ? "–" : money(customer[age]),
                ),
                money(customer.total),
              ],
            }))}
          />
          {data.totalCustomers > PAGE_SIZE ? (
            <PaginationControls
              currentPage={page}
              displayedResults={data.customers.length}
              onPageChange={setPage}
              totalPages={Math.ceil(data.totalCustomers / PAGE_SIZE)}
            />
          ) : null}
        </>
      )}
    </SectionCard>
  );
}

/** As a percentage. Null when there was nothing to compare with. */
function ratio(part: number, whole: number): number | null {
  return whole === 0 ? null : Math.round((part / whole) * 1000) / 10;
}

/** The API counts the months in UTC. */
function firstMonth(count: number): string {
  const now = new Date();

  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1 - count, 1),
  )
    .toISOString()
    .slice(0, 7);
}
