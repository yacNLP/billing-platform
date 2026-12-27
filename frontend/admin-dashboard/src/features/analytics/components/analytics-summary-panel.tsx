"use client";

import Link from "next/link";

import type { I18n, MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { useGetAnalyticsSummaryQuery } from "@/features/analytics/analytics-api";
import { OnboardingChecklist } from "@/features/onboarding/components/onboarding-checklist";
import type {
  AnalyticsSummary,
  SubscriptionsByPlan,
} from "@/features/analytics/types";
import { revenueActionTypeLabels } from "@/features/revenue-actions/labels";
import { getEntityLink } from "@/features/revenue-actions/entity-link";
import { useGetRevenueActionsQuery } from "@/features/revenue-actions/revenue-actions-api";
import type {
  RevenueAction,
  RevenueActionSeverity,
} from "@/features/revenue-actions/types";

type MetricFormat = "money" | "percent";
type MetricTone = "default" | "success" | "warning" | "danger" | "accent";

type MetricDefinition = {
  description?: string;
  format?: MetricFormat;
  key: keyof Omit<AnalyticsSummary, "currencies" | "subscriptionsByPlan">;
  label: MessageKey;
  tone?: MetricTone;
};

const collectionRiskMetrics: MetricDefinition[] = [
  {
    key: "overdueAmount",
    label: "Overdue amount",
    format: "money",
    tone: "danger",
  },
  {
    key: "overdueInvoices",
    label: "Overdue invoices",
    tone: "danger",
  },
  {
    key: "failedPayments",
    label: "Failed payments",
    tone: "danger",
  },
  {
    key: "pastDueSubscriptions",
    label: "Past due subscriptions",
    tone: "warning",
  },
];

const secondaryGroups: Array<{
  description: MessageKey;
  eyebrow: MessageKey;
  metrics: MetricDefinition[];
  title: MessageKey;
}> = [
  {
    eyebrow: "Subscriptions",
    title: "Subscription health",
    description: "Customer base and active recurring relationships.",
    metrics: [
      { key: "totalCustomers", label: "Customers" },
      {
        key: "activeSubscriptions",
        label: "Active subscriptions",
        tone: "success",
      },
      { key: "pastDueSubscriptions", label: "Past due", tone: "warning" },
      { key: "suspendedSubscriptions", label: "Suspended", tone: "warning" },
      { key: "upcomingSubscriptions", label: "Not started yet" },
    ],
  },
  {
    eyebrow: "Invoices",
    title: "Invoice status",
    description: "Issued, collected, and overdue invoice activity.",
    metrics: [
      { key: "issuedInvoices", label: "Issued invoices", tone: "warning" },
      { key: "paidInvoices", label: "Paid invoices", tone: "success" },
      { key: "overdueInvoices", label: "Overdue invoices", tone: "danger" },
      {
        key: "totalAmountDue",
        label: "Amount due",
        format: "money",
        tone: "warning",
      },
    ],
  },
  {
    eyebrow: "Payments",
    title: "Payment status",
    description: "Payment outcomes and collection reliability.",
    metrics: [
      { key: "successfulPayments", label: "Successful", tone: "success" },
      { key: "failedPayments", label: "Failed", tone: "danger" },
      {
        key: "paymentSuccessRate",
        label: "Success rate",
        format: "percent",
        tone: "success",
      },
    ],
  },
];

const toneClassNames: Record<
  MetricTone,
  {
    accent: string;
    border: string;
    soft: string;
    text: string;
  }
> = {
  default: {
    accent: "bg-slate-900",
    border: "border-[var(--color-border)]",
    soft: "bg-white/90",
    text: "text-slate-950",
  },
  success: {
    accent: "bg-emerald-600",
    border: "border-emerald-200",
    soft: "bg-emerald-50",
    text: "text-emerald-900",
  },
  warning: {
    accent: "bg-amber-600",
    border: "border-amber-200",
    soft: "bg-amber-50",
    text: "text-amber-950",
  },
  danger: {
    accent: "bg-red-600",
    border: "border-red-200",
    soft: "bg-red-50",
    text: "text-red-950",
  },
  accent: {
    accent: "bg-[var(--color-accent)]",
    border: "border-indigo-200",
    soft: "bg-[var(--color-accent-soft)]",
    text: "text-[var(--color-accent)]",
  },
};

const actionSeverityClassNameMap: Record<RevenueActionSeverity, string> = {
  HIGH: "inline-flex rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-red-700",
  MEDIUM:
    "inline-flex rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-amber-700",
  LOW: "inline-flex rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-slate-600",
};

export function AnalyticsSummaryPanel() {
  const { t } = useI18n();
  const { data, error, isLoading, isFetching } = useGetAnalyticsSummaryQuery();

  if (isLoading) {
    return (
      <StatePanel
        title={t("RevenueOps Dashboard")}
        message={t("Loading analytics summary...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        title={t("RevenueOps Dashboard")}
        message={t("Unable to load analytics summary.")}
      />
    );
  }

  if (!data) {
    return (
      <StatePanel
        title={t("RevenueOps Dashboard")}
        message={t("No analytics data available.")}
      />
    );
  }

  return (
    <main className="pb-8 pt-1">
      <section className="w-full space-y-8">
        <header className="flex flex-col gap-4 border-b border-[var(--color-border)] pb-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl space-y-3">
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
              {t("Analytics")}
            </p>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950 md:text-5xl">
              {t("RevenueOps Dashboard")}
            </h2>
            <p className="max-w-2xl text-base leading-7 text-slate-600">
              {t(
                "Business-oriented view of recurring revenue, collection risk, and subscription activity.",
              )}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-slate-600">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)]" />
              {t("Tenant billing overview")}
            </span>
            {isFetching ? (
              <span className="rounded-full border border-indigo-100 bg-[var(--color-accent-soft)] px-4 py-2 text-sm font-medium text-[var(--color-accent)]">
                {t("Refreshing")}
              </span>
            ) : null}
          </div>
        </header>

        <OnboardingChecklist />

        {data.currencies.length > 1 ? (
          <p
            className="rounded-[1.25rem] border border-amber-200 bg-amber-50 px-5 py-4 text-sm leading-6 text-amber-950"
            role="status"
          >
            {t(
              "This workspace bills in {currencies}. The amounts below are added up without any conversion: use them with care.",
              { currencies: data.currencies.join(", ") },
            )}
          </p>
        ) : null}

        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1.6fr_0.8fr]">
          <FinancialPositionPanel data={data} />
          <OperatingSnapshot data={data} />
        </section>

        <RecommendedActionsPanel />

        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1.45fr_1fr]">
          <CollectionRiskPanel data={data} />
          <SubscriptionsByPlanPanel items={data.subscriptionsByPlan} />
        </section>

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {secondaryGroups.map((group) => (
            <MetricGroup
              data={data}
              description={group.description}
              eyebrow={group.eyebrow}
              key={group.title}
              metrics={group.metrics}
              title={group.title}
            />
          ))}
        </section>
      </section>
    </main>
  );
}

type StatePanelProps = {
  title: string;
  message: string;
};

function StatePanel({ title, message }: StatePanelProps) {
  const { t } = useI18n();
  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            {t("Analytics")}
          </p>
          <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
            {title}
          </h2>
          <p className="text-base leading-7 text-slate-600">{message}</p>
        </div>
      </section>
    </main>
  );
}

function FinancialPositionPanel({ data }: { data: AnalyticsSummary }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <section className="rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-7 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
      <SectionHeader
        eyebrow={t("Business overview")}
        title={t("Financial position")}
        description={t("Current recurring revenue and billing exposure.")}
      />

      <div className="mt-8 grid grid-cols-1 gap-6 2xl:grid-cols-[1.15fr_0.85fr]">
        <div className="rounded-[1.5rem] border border-indigo-100 bg-[var(--color-accent-soft)] p-4 sm:p-6">
          <p className="text-sm font-medium text-[var(--color-accent)]">
            {t("Estimated MRR")}
          </p>
          <p className="mt-3 text-5xl font-semibold tracking-[-0.04em] text-slate-950">
            {formatAmount(data.estimatedMrr, data.currencies, i18n)}
          </p>
          <p className="mt-3 max-w-sm text-sm leading-6 text-slate-600">
            {t(
              "An estimate of what the active and past due subscriptions bill each month. It is not the revenue really collected.",
            )}
          </p>
          <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <MrrItem
              className="border-emerald-200 text-emerald-700"
              currencies={data.currencies}
              label={t("Active MRR")}
              value={data.activeMrr}
            />
            <MrrItem
              className="border-red-200 text-red-700"
              currencies={data.currencies}
              label={t("Past due MRR")}
              value={data.pastDueMrr}
            />
            <MrrItem
              className="border-violet-200 text-violet-700"
              currencies={data.currencies}
              label={t("Suspended MRR")}
              note={t("Not included above")}
              value={data.suspendedMrr}
            />
          </dl>
        </div>

        <dl className="grid gap-3">
          <MetricRow
            label={t("Collected this month")}
            note={t("Before refunds made outside RevenueOps")}
            value={formatAmount(data.revenueThisMonth, data.currencies, i18n)}
          />
          <MetricRow
            label={t("Total collected")}
            note={t("Before refunds made outside RevenueOps")}
            tone="success"
            value={formatAmount(data.totalRevenuePaid, data.currencies, i18n)}
          />
          <MetricRow
            label={t("Amount due")}
            tone="warning"
            value={formatAmount(data.totalAmountDue, data.currencies, i18n)}
          />
          <MetricRow
            label={t("Payment success rate")}
            tone="success"
            value={formatMetricValue(
              data.paymentSuccessRate,
              data.currencies,
              "percent",
              i18n,
            )}
          />
        </dl>
      </div>
    </section>
  );
}

type MrrItemProps = {
  className: string;
  currencies: string[];
  label: string;
  note?: string;
  value: number;
};

function MrrItem({ className, currencies, label, note, value }: MrrItemProps) {
  const i18n = useI18n();
  return (
    <div className={`rounded-xl border bg-white px-3 py-2 ${className}`}>
      <dt className="text-xs font-semibold">{label}</dt>
      <dd className="break-words mt-1 text-lg font-semibold text-slate-950">
        {formatAmount(value, currencies, i18n)}
        {note ? (
          <span className="block text-xs font-normal text-slate-600">
            {note}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

function OperatingSnapshot({ data }: { data: AnalyticsSummary }) {
  const { formatNumber, t } = useI18n();
  return (
    <aside className="rounded-[2rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
      <SectionHeader
        eyebrow={t("Snapshot")}
        title={t("Operational snapshot")}
        description={t("The numbers an operator should scan first.")}
      />

      <dl className="mt-6 space-y-3">
        <MetricRow
          label={t("Customers")}
          value={formatNumber(data.totalCustomers)}
        />
        <MetricRow
          label={t("Active subscriptions")}
          tone="success"
          value={formatNumber(data.activeSubscriptions)}
        />
        <MetricRow
          label={t("Issued invoices")}
          tone="warning"
          value={formatNumber(data.issuedInvoices)}
        />
        <MetricRow
          label={t("Overdue invoices")}
          tone="danger"
          value={formatNumber(data.overdueInvoices)}
        />
        <MetricRow
          label={t("Failed payments")}
          tone="danger"
          value={formatNumber(data.failedPayments)}
        />
      </dl>
    </aside>
  );
}

function RecommendedActionsPanel() {
  const { t } = useI18n();
  const { data, error, isLoading } = useGetRevenueActionsQuery({
    page: 1,
    pageSize: 3,
  });

  return (
    <section className="rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <SectionHeader
          eyebrow={t("Action Center")}
          title={t("Recommended actions")}
          description={t(
            "The highest-priority revenue issues detected from billing activity.",
          )}
        />

        <Link
          className="inline-flex rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          href="/revenue-actions"
        >
          {t("View all actions")}
        </Link>
      </div>

      {isLoading ? (
        <p className="mt-6 rounded-[1.25rem] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm text-slate-600">
          {t("Loading recommended actions...")}
        </p>
      ) : error ? (
        <p className="mt-6 rounded-[1.25rem] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {t("Unable to load recommended actions.")}
        </p>
      ) : !data || data.data.length === 0 ? (
        <p className="mt-6 rounded-[1.25rem] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm text-slate-600">
          {t("No recommended actions need attention right now.")}
        </p>
      ) : (
        <ul className="mt-6 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white">
          {data.data.map((action) => (
            <RecommendedActionItem action={action} key={action.key} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RecommendedActionItem({ action }: { action: RevenueAction }) {
  const { tApi, formatMoney, t } = useI18n();
  const { href } = getEntityLink(action);

  return (
    <li className="flex flex-col gap-4 px-4 py-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={actionSeverityClassNameMap[action.severity]}>
            {t(action.severity)}
          </span>
          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
            {t(revenueActionTypeLabels[action.type])}
          </span>
        </div>
        <p className="mt-2 text-sm font-semibold text-slate-950">
          {tApi(action.title)}
        </p>
        {action.amount !== undefined && action.currency ? (
          <p className="mt-1 text-sm text-slate-600">
            {formatMoney(action.amount, action.currency)}
          </p>
        ) : null}
      </div>

      <Link
        className="inline-flex rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 lg:shrink-0"
        href={href}
      >
        {action.entityType === "invoice"
          ? t("View invoice")
          : t("View subscription")}
      </Link>
    </li>
  );
}

type SectionHeaderProps = {
  description: string;
  eyebrow: string;
  title: string;
};

function SectionHeader({ description, eyebrow, title }: SectionHeaderProps) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--color-accent)]">
        {eyebrow}
      </p>
      <h3 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
        {title}
      </h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
    </div>
  );
}

function CollectionRiskPanel({ data }: { data: AnalyticsSummary }) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <section className="rounded-[2rem] border border-red-100 bg-white/90 p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <SectionHeader
          eyebrow={t("Collection risk")}
          title={t("Revenue that needs attention")}
          description={t(
            "Overdue invoices, failed payments, and subscriptions at risk.",
          )}
        />

        <div className="rounded-[1.25rem] border border-red-200 bg-red-50 px-4 py-3 text-red-950">
          <p className="text-sm font-medium text-red-700">
            {t("Overdue amount")}
          </p>
          <p className="mt-1 text-2xl font-semibold tracking-tight">
            {formatAmount(data.overdueAmount, data.currencies, i18n)}
          </p>
        </div>
      </div>

      <dl className="mt-6 divide-y divide-red-100 rounded-[1.25rem] border border-red-100 bg-red-50/40">
        {collectionRiskMetrics.map((metric) => (
          <RiskMetricLine
            key={metric.key}
            label={t(metric.label)}
            tone={metric.tone}
            value={formatMetricValue(
              data[metric.key],
              data.currencies,
              metric.format,
              i18n,
            )}
          />
        ))}
      </dl>
    </section>
  );
}

function SubscriptionsByPlanPanel({ items }: { items: SubscriptionsByPlan[] }) {
  const { formatNumber, t } = useI18n();
  const maxSubscriptions = Math.max(
    ...items.map((item) => item.activeSubscriptions),
    0,
  );

  return (
    <section className="rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
      <SectionHeader
        eyebrow={t("Plan mix")}
        title={t("Subscriptions by plan")}
        description={t("Active subscriptions grouped by current plan.")}
      />

      <div className="mt-6 space-y-5">
        {items.length > 0 ? (
          items.map((item) => {
            const width =
              maxSubscriptions > 0
                ? `${Math.max((item.activeSubscriptions / maxSubscriptions) * 100, 8)}%`
                : "0%";

            return (
              <div className="space-y-2" key={item.planId}>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-950">
                      {item.planName}
                    </p>
                    <p className="mt-0.5 text-xs uppercase tracking-[0.16em] text-slate-600">
                      {item.planCode}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-slate-950">
                    {formatNumber(item.activeSubscriptions)}
                  </p>
                </div>

                <div className="h-2 rounded-full bg-[var(--color-surface)]">
                  <div
                    className="h-2 rounded-full bg-slate-700"
                    style={{ width }}
                  />
                </div>
              </div>
            );
          })
        ) : (
          <p className="text-sm text-slate-600">
            {t("No active subscriptions by plan yet.")}
          </p>
        )}
      </div>
    </section>
  );
}

type MetricGroupProps = {
  data: AnalyticsSummary;
  description: MessageKey;
  eyebrow: MessageKey;
  metrics: MetricDefinition[];
  title: MessageKey;
};

function MetricGroup({
  data,
  description,
  eyebrow,
  metrics,
  title,
}: MetricGroupProps) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <section className="rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
      <SectionHeader
        eyebrow={t(eyebrow)}
        title={t(title)}
        description={t(description)}
      />

      <dl className="mt-6 space-y-4">
        {metrics.map((metric) => (
          <CompactMetric
            key={metric.key}
            label={t(metric.label)}
            tone={metric.tone}
            value={formatMetricValue(
              data[metric.key],
              data.currencies,
              metric.format,
              i18n,
            )}
          />
        ))}
      </dl>
    </section>
  );
}

type CompactMetricProps = {
  label: string;
  tone?: MetricTone;
  value: string;
};

function CompactMetric({ label, tone = "default", value }: CompactMetricProps) {
  return <MetricRow label={label} tone={tone} value={value} />;
}

function RiskMetricLine({
  label,
  tone = "default",
  value,
}: CompactMetricProps) {
  const toneClassNames = getToneClassNames(tone);

  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <dt className="text-sm font-medium text-slate-700">{label}</dt>
      <dd
        className={`text-base font-semibold tracking-tight ${toneClassNames.text}`}
      >
        {value}
      </dd>
    </div>
  );
}

type MetricRowProps = {
  label: string;
  note?: string;
  tone?: MetricTone;
  value: string;
};

function MetricRow({ label, note, tone = "default", value }: MetricRowProps) {
  const toneClassNames = getToneClassNames(tone);

  return (
    <div className="flex items-center justify-between gap-4 rounded-[1.25rem] border border-[var(--color-border)] bg-white/70 px-4 py-3">
      <dt className="text-sm font-medium text-slate-600">
        {label}
        {note ? (
          <span className="block text-xs font-normal text-slate-600">
            {note}
          </span>
        ) : null}
      </dt>
      <dd
        className={`text-lg font-semibold tracking-tight ${toneClassNames.text}`}
      >
        {value}
      </dd>
    </div>
  );
}

function getToneClassNames(tone: MetricTone) {
  return toneClassNames[tone];
}

/** Amounts in several currencies are added up without any conversion. */
function formatAmount(
  cents: number,
  currencies: string[],
  { formatMoney }: I18n,
) {
  return formatMoney(cents, currencies.join(" + "));
}

function formatMetricValue(
  value: number,
  currencies: string[],
  format: MetricFormat | undefined,
  i18n: I18n,
) {
  if (format === "money") {
    return formatAmount(value, currencies, i18n);
  }

  if (format === "percent") {
    return i18n.formatPercent(value);
  }

  return i18n.formatNumber(value);
}
