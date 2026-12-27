"use client";

import { FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import type { I18n, MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { StatePanel } from "@/components/admin/state-panel";
import { auditLogActionLabels } from "@/features/audit-logs/labels";
import { useGetAuditLogsQuery } from "@/features/audit-logs/audit-logs-api";
import type {
  AuditLogEntityType,
  AuditLog,
  AuditLogsQueryParams,
} from "@/features/audit-logs/types";
import { pageSizeOptions } from "@/lib/pagination";
import { parsePositiveInteger } from "@/lib/query-params";

const auditLogEntityTypes: [AuditLogEntityType, MessageKey][] = [
  ["customer", "Customer"],
  ["product", "Product"],
  ["plan", "Plan"],
  ["subscription", "Subscription"],
  ["invoice", "Invoice"],
  ["payment", "Payment"],
  ["e_invoicing", "Electronic invoicing"],
  ["admin_job", "Admin job"],
  ["tenant_settings", "Tenant settings"],
  ["team_member", "Team member"],
  ["credit_note", "Credit note"],
  ["refund", "Refund"],
  ["workspace", "Workspace"],
  ["demo", "Demo"],
  ["auth", "Auth"],
] as const;

const actionLabelMap: Record<string, MessageKey | undefined> =
  auditLogActionLabels;
const entityTypeLabelMap: Record<string, MessageKey | undefined> =
  Object.fromEntries(auditLogEntityTypes);

/** The fields of the form, named as in the address of the page. */
const FILTERS = [
  "action",
  "entityType",
  "entityId",
  "actor",
  "from",
  "to",
  "pageSize",
];

function getQueryParams(searchParams: URLSearchParams): AuditLogsQueryParams {
  return {
    page: parsePositiveInteger(searchParams.get("page")) ?? 1,
    pageSize: parsePositiveInteger(searchParams.get("pageSize")) ?? 20,
    action: searchParams.get("action") || undefined,
    entityType: searchParams.get("entityType") || undefined,
    entityId: parsePositiveInteger(searchParams.get("entityId")),
    actor: searchParams.get("actor") || undefined,
    from: toInstant(searchParams.get("from")),
    to: toInstant(searchParams.get("to"), 1),
  };
}

/** Midnight of a day where the user is, or of the day after with 1. */
function toInstant(day: string | null, addedDays = 0): string | undefined {
  const [year, month, date] = (day ?? "").split("-").map(Number);
  const instant = new Date(year, month - 1, date + addedDays);

  return Number.isNaN(instant.getTime()) ? undefined : instant.toISOString();
}

function formatAction(action: string, { t }: I18n) {
  const label = actionLabelMap[action];

  return label ? t(label) : action;
}

function formatEntityType(entityType: string, { t }: I18n) {
  const label = entityTypeLabelMap[entityType];

  return label ? t(label) : entityType;
}

function formatMetadata(metadata: unknown, { t }: I18n): string {
  if (metadata === null || metadata === undefined) {
    return t("No metadata");
  }

  if (typeof metadata === "string") {
    return metadata;
  }

  try {
    return JSON.stringify(metadata);
  } catch {
    return t("Metadata unavailable");
  }
}

function hasActiveFilters(queryParams: AuditLogsQueryParams) {
  return Boolean(
    queryParams.action ||
    queryParams.entityType ||
    queryParams.entityId ||
    queryParams.actor ||
    queryParams.from ||
    queryParams.to,
  );
}

function AuditLogRow({ log }: { log: AuditLog }) {
  const i18n = useI18n();
  const { formatDateTime, t } = i18n;
  const metadata = formatMetadata(log.metadata, i18n);

  return (
    <article className="rounded-[1.5rem] border border-[var(--color-border)] bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.05)]">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[130px_minmax(0,1.2fr)_120px_minmax(0,1fr)_minmax(0,1.4fr)] xl:items-start">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
            {t("Created")}
          </p>
          <p className="mt-1 text-sm font-medium text-slate-800">
            {formatDateTime(log.createdAt)}
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
            {t("Action")}
          </p>
          <p className="mt-1 break-words text-base font-semibold text-slate-950">
            {formatAction(log.action, i18n)}
          </p>
          <p className="mt-1 truncate text-xs text-slate-600">{log.action}</p>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
            {t("Entity")}
          </p>
          <p className="mt-1 text-sm font-medium text-slate-800">
            {formatEntityType(log.entityType, i18n)}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {log.entityId
              ? t("ID #{entityId}", { entityId: log.entityId })
              : t("No entity ID")}
          </p>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
            {t("Actor")}
          </p>
          <p
            className="mt-1 truncate text-sm font-medium text-slate-800"
            title={log.actor?.email}
          >
            {log.actor
              ? (log.actor.name ?? log.actor.email)
              : isByCustomer(log.metadata)
                ? t("Customer")
                : t("System")}
          </p>
        </div>

        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
            {t("Metadata")}
          </p>
          <p className="mt-1 line-clamp-3 break-words rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-3 py-2 font-mono text-xs leading-5 text-slate-600">
            {metadata}
          </p>
        </div>
      </div>
    </article>
  );
}

export function AuditLogsList() {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryParams = getQueryParams(searchParams);
  const { data, error, isLoading, isFetching } = useGetAuditLogsQuery(
    queryParams,
    { refetchOnMountOrArgChange: true },
  );

  function replaceSearchParams(nextParams: URLSearchParams) {
    const queryString = nextParams.toString();
    router.replace(queryString ? pathname + "?" + queryString : pathname, {
      scroll: false,
    });
  }

  function handleFiltersSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextParams = new URLSearchParams(searchParams.toString());
    const formData = new FormData(event.currentTarget);

    for (const name of FILTERS) {
      const value = String(formData.get(name) ?? "").trim();

      if (value) {
        nextParams.set(name, value);
      } else {
        nextParams.delete(name);
      }
    }

    nextParams.set("page", "1");
    replaceSearchParams(nextParams);
  }

  function handleResetFilters() {
    const nextParams = new URLSearchParams();
    nextParams.set("page", "1");
    nextParams.set("pageSize", String(queryParams.pageSize ?? 20));
    replaceSearchParams(nextParams);
  }

  function handlePageChange(nextPage: number) {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("page", String(nextPage));
    replaceSearchParams(nextParams);
  }

  if (isLoading) {
    return (
      <StatePanel
        eyebrow={t("Audit Logs")}
        title={t("Workspace activity")}
        message={t("Loading audit logs...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        eyebrow={t("Audit Logs")}
        title={t("Workspace activity")}
        message={t("Unable to load audit logs.")}
      />
    );
  }

  if (!data || data.total === 0) {
    return (
      <StatePanel
        action={
          hasActiveFilters(queryParams) ? (
            <button
              className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              onClick={handleResetFilters}
              type="button"
            >
              {t("Reset filters")}
            </button>
          ) : null
        }
        eyebrow={t("Audit Logs")}
        title={t("Workspace activity")}
        message={
          hasActiveFilters(queryParams)
            ? t("No audit logs match the current filters.")
            : t("No audit logs have been recorded yet.")
        }
      />
    );
  }

  const isEmptyCurrentPage = data.data.length === 0;

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <PageHeader
          eyebrow={t("Audit Logs")}
          title={t("Audit Logs")}
          description={t(
            "Track workspace activity and security-sensitive operations.",
          )}
        />

        <form
          className="mt-6 grid grid-cols-1 gap-3 rounded-[1.5rem] border border-[var(--color-border)] bg-white px-5 py-4 shadow-[0_14px_38px_rgba(15,23,42,0.04)] md:grid-cols-2 xl:grid-cols-4 xl:items-end"
          onSubmit={handleFiltersSubmit}
        >
          <label className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
              {t("Action")}
            </span>
            <select
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[var(--color-accent)] focus:ring-4 focus:ring-[var(--color-accent-soft)]"
              defaultValue={queryParams.action ?? ""}
              name="action"
            >
              <option value="">{t("All actions")}</option>
              {Object.entries(auditLogActionLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
              {t("Entity")}
            </span>
            <select
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[var(--color-accent)] focus:ring-4 focus:ring-[var(--color-accent-soft)]"
              defaultValue={queryParams.entityType ?? ""}
              name="entityType"
            >
              <option value="">{t("All entities")}</option>
              {auditLogEntityTypes.map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
              {t("Entity ID")}
            </span>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[var(--color-accent)] focus:ring-4 focus:ring-[var(--color-accent-soft)]"
              defaultValue={queryParams.entityId ?? ""}
              min={1}
              name="entityId"
              placeholder={t("Any")}
              type="number"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
              {t("Actor")}
            </span>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[var(--color-accent)] focus:ring-4 focus:ring-[var(--color-accent-soft)]"
              defaultValue={searchParams.get("actor") ?? ""}
              name="actor"
              placeholder={t("Name or email")}
              type="search"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
              {t("From")}
            </span>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[var(--color-accent)] focus:ring-4 focus:ring-[var(--color-accent-soft)]"
              defaultValue={searchParams.get("from") ?? ""}
              name="from"
              type="date"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
              {t("To")}
            </span>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[var(--color-accent)] focus:ring-4 focus:ring-[var(--color-accent-soft)]"
              defaultValue={searchParams.get("to") ?? ""}
              name="to"
              type="date"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
              {t("Page size")}
            </span>
            <select
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[var(--color-accent)] focus:ring-4 focus:ring-[var(--color-accent-soft)]"
              defaultValue={queryParams.pageSize ?? 20}
              name="pageSize"
            >
              {pageSizeOptions.map((pageSize) => (
                <option key={pageSize} value={pageSize}>
                  {t("{pageSize} / page", { pageSize })}
                </option>
              ))}
            </select>
          </label>

          <button
            className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
            type="submit"
          >
            {t("Apply")}
          </button>
          <button
            className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            onClick={handleResetFilters}
            type="button"
          >
            {t("Reset")}
          </button>
        </form>

        <div className="mt-6 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-slate-700">
            {t("{count} audit log found|{count} audit logs found", {
              count: data.total,
            })}
          </p>
          {isFetching ? (
            <p className="text-sm text-slate-600">
              {t("Refreshing audit logs...")}
            </p>
          ) : null}
        </div>

        {isEmptyCurrentPage ? (
          <p className="mt-8 rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 text-sm text-slate-600">
            {t("No audit logs on this page.")}
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {data.data.map((log) => (
              <AuditLogRow key={log.id} log={log} />
            ))}
          </div>
        )}

        <PaginationControls
          currentPage={data.page}
          displayedResults={data.data.length}
          onPageChange={handlePageChange}
          totalPages={data.totalPages}
        />
      </section>
    </main>
  );
}

/** Done from the portal, where nobody has an account. */
function isByCustomer(metadata: unknown): boolean {
  return (
    typeof metadata === "object" &&
    metadata !== null &&
    "by" in metadata &&
    metadata.by === "customer"
  );
}
