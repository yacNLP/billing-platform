"use client";

import Link from "next/link";
import { FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { StatePanel } from "@/components/admin/state-panel";
import { revenueActionTypeLabels } from "@/features/revenue-actions/labels";
import { getEntityLink } from "@/features/revenue-actions/entity-link";
import { useGetRevenueActionsQuery } from "@/features/revenue-actions/revenue-actions-api";
import type {
  RevenueActionSeverity,
  RevenueActionsQueryParams,
  RevenueActionType,
} from "@/features/revenue-actions/types";
import { pageSizeOptions } from "@/lib/pagination";
import { parsePositiveInteger } from "@/lib/query-params";

const severityClassNameMap: Record<RevenueActionSeverity, string> = {
  HIGH: "inline-flex rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-red-700",
  MEDIUM:
    "inline-flex rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-amber-700",
  LOW: "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-slate-600",
};

const revenueActionTypes = Object.keys(
  revenueActionTypeLabels,
) as RevenueActionType[];

function parseSeverity(
  value: string | null,
): RevenueActionSeverity | undefined {
  if (value === "HIGH" || value === "MEDIUM" || value === "LOW") {
    return value;
  }

  return undefined;
}

function parseType(value: string | null): RevenueActionType | undefined {
  return revenueActionTypes.find((type) => type === value);
}

function getQueryParams(
  searchParams: URLSearchParams,
): RevenueActionsQueryParams {
  return {
    page: parsePositiveInteger(searchParams.get("page")) ?? 1,
    pageSize: parsePositiveInteger(searchParams.get("pageSize")) ?? 20,
    severity: parseSeverity(searchParams.get("severity")),
    type: parseType(searchParams.get("type")),
  };
}

export function RevenueActionsList() {
  const { tApi, formatMoney, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryParams = getQueryParams(searchParams);
  const { data, error, isLoading, isFetching } =
    useGetRevenueActionsQuery(queryParams);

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
    const normalizedSeverity = String(formData.get("severity") ?? "").trim();
    const normalizedType = String(formData.get("type") ?? "").trim();
    const normalizedPageSize = String(formData.get("pageSize") ?? "").trim();

    if (normalizedSeverity) {
      nextParams.set("severity", normalizedSeverity);
    } else {
      nextParams.delete("severity");
    }

    if (normalizedType) {
      nextParams.set("type", normalizedType);
    } else {
      nextParams.delete("type");
    }

    if (normalizedPageSize) {
      nextParams.set("pageSize", normalizedPageSize);
    } else {
      nextParams.delete("pageSize");
    }

    nextParams.set("page", "1");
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
        eyebrow={t("Action Center")}
        title={t("Revenue actions")}
        message={t("Loading recommended actions...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        eyebrow={t("Action Center")}
        title={t("Revenue actions")}
        message={t("Unable to load revenue actions.")}
      />
    );
  }

  if (!data || data.total === 0) {
    return (
      <StatePanel
        eyebrow={t("Action Center")}
        title={t("Revenue actions")}
        message={t("No revenue actions need attention right now.")}
      />
    );
  }

  const isEmptyCurrentPage = data.data.length === 0;

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <PageHeader
          eyebrow={t("Action Center")}
          title={t("Revenue actions")}
          description={t(
            "Prioritized billing issues detected from invoices, subscriptions, and payments.",
          )}
        />

        <div className="mt-6 flex flex-col gap-3 rounded-[1.5rem] border border-[var(--color-border)] bg-white px-5 py-4 shadow-[0_14px_38px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-950">
              {t("Recommended actions")}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {t("{count} action detected.|{count} actions detected.", {
                count: data.total,
              })}
            </p>
          </div>

          <form
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[160px_230px_150px_auto] lg:items-end"
            onSubmit={handleFiltersSubmit}
          >
            <label className="space-y-1.5">
              <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
                {t("Severity")}
              </span>
              <select
                className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[var(--color-accent)] focus:ring-4 focus:ring-[var(--color-accent-soft)]"
                defaultValue={queryParams.severity ?? ""}
                name="severity"
              >
                <option value="">{t("All severities")}</option>
                <option value="HIGH">{t("HIGH")}</option>
                <option value="MEDIUM">{t("MEDIUM")}</option>
                <option value="LOW">{t("LOW")}</option>
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
                {t("Type")}
              </span>
              <select
                className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-[var(--color-accent)] focus:ring-4 focus:ring-[var(--color-accent-soft)]"
                defaultValue={queryParams.type ?? ""}
                name="type"
              >
                <option value="">{t("All types")}</option>
                {revenueActionTypes.map((type) => (
                  <option key={type} value={type}>
                    {t(revenueActionTypeLabels[type])}
                  </option>
                ))}
              </select>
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
              className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              type="submit"
            >
              {t("Apply")}
            </button>
          </form>
        </div>

        {isFetching ? (
          <p className="mt-6 text-sm text-slate-600">
            {t("Refreshing revenue actions...")}
          </p>
        ) : null}

        {isEmptyCurrentPage ? (
          <p className="mt-8 rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 text-sm text-slate-600">
            {t("No revenue actions on this page.")}
          </p>
        ) : null}

        <div className="mt-8 overflow-hidden rounded-[1.5rem] border border-[var(--color-border)] bg-white">
          <ul className="divide-y divide-[var(--color-border)]">
            {data.data.map((action) => {
              const entityLink = getEntityLink(action);

              return (
                <li
                  className="bg-white px-5 py-5 transition hover:bg-slate-50/80"
                  key={action.key}
                >
                  <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)_minmax(0,0.7fr)_150px] xl:items-center">
                    <div className="space-y-2">
                      <span className={severityClassNameMap[action.severity]}>
                        {t(action.severity)}
                      </span>
                      <p className="text-sm font-semibold text-slate-950">
                        {t(revenueActionTypeLabels[action.type])}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-950">
                        {tApi(action.title)}
                      </p>
                      <p className="mt-1 text-sm leading-6 text-slate-600">
                        {tApi(action.description)}
                      </p>
                      <p className="mt-2 text-sm font-medium text-slate-700">
                        {tApi(action.suggestedAction)}
                      </p>
                    </div>

                    <div>
                      {action.amount !== undefined && action.currency ? (
                        <>
                          <p className="text-sm font-semibold text-slate-950">
                            {formatMoney(action.amount, action.currency)}
                          </p>
                          <p className="mt-1 text-xs uppercase tracking-[0.16em] text-slate-600">
                            {t("Amount at risk")}
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-slate-600">
                          {t("No amount attached")}
                        </p>
                      )}
                    </div>

                    <div className="flex xl:justify-end">
                      <Link
                        className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                        href={entityLink.href}
                      >
                        {t(entityLink.label)}
                      </Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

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
