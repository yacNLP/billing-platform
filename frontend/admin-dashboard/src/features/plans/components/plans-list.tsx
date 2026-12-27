"use client";

import Link from "next/link";
import { FormEvent, ReactNode, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { StatePanel } from "@/components/admin/state-panel";
import { useGetPlansQuery } from "@/features/plans/plans-api";
import type { PlansQueryParams } from "@/features/plans/types";
import { formatInterval, formatPricing } from "@/features/plans/pricing";
import { pageSizeOptions } from "@/lib/pagination";
import { parsePositiveInteger } from "@/lib/query-params";

type PlansListProps = {
  action?: ReactNode;
};

function getQueryParams(searchParams: URLSearchParams): PlansQueryParams {
  const page = parsePositiveInteger(searchParams.get("page")) ?? 1;
  const pageSize = parsePositiveInteger(searchParams.get("pageSize")) ?? 20;
  const search = searchParams.get("search")?.trim();
  const active = searchParams.get("active");
  const currency = searchParams.get("currency")?.trim().toUpperCase();
  const sort = searchParams.get("sort");
  const order = searchParams.get("order");

  return {
    page,
    pageSize,
    search: search || undefined,
    active: active === "true" || active === "false" ? active : undefined,
    currency: currency || undefined,
    sort:
      sort === "id" ||
      sort === "code" ||
      sort === "name" ||
      sort === "amount" ||
      sort === "createdAt"
        ? sort
        : undefined,
    order: order === "asc" || order === "desc" ? order : undefined,
  };
}

function hasActiveFilters(queryParams: PlansQueryParams): boolean {
  return Boolean(
    queryParams.search || queryParams.active || queryParams.currency,
  );
}

export function PlansList({ action }: PlansListProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [areFiltersOpen, setAreFiltersOpen] = useState(false);

  const queryParams = getQueryParams(searchParams);
  const { data, error, isLoading, isFetching } = useGetPlansQuery(queryParams);

  function replaceSearchParams(nextParams: URLSearchParams) {
    const queryString = nextParams.toString();
    router.replace(queryString ? `${pathname}?${queryString}` : pathname, {
      scroll: false,
    });
  }

  function handleFiltersSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextParams = new URLSearchParams(searchParams.toString());
    const formData = new FormData(event.currentTarget);
    const normalizedSearch = String(formData.get("search") ?? "").trim();
    const normalizedActive = String(formData.get("active") ?? "").trim();
    const normalizedCurrency = String(formData.get("currency") ?? "")
      .trim()
      .toUpperCase();
    const normalizedSort = String(formData.get("sort") ?? "").trim();
    const normalizedOrder = String(formData.get("order") ?? "").trim();
    const normalizedPageSize = String(formData.get("pageSize") ?? "").trim();

    if (normalizedSearch) {
      nextParams.set("search", normalizedSearch);
    } else {
      nextParams.delete("search");
    }

    if (normalizedActive) {
      nextParams.set("active", normalizedActive);
    } else {
      nextParams.delete("active");
    }

    if (normalizedCurrency) {
      nextParams.set("currency", normalizedCurrency);
    } else {
      nextParams.delete("currency");
    }

    if (normalizedSort) {
      nextParams.set("sort", normalizedSort);
    } else {
      nextParams.delete("sort");
    }

    if (normalizedOrder) {
      nextParams.set("order", normalizedOrder);
    } else {
      nextParams.delete("order");
    }

    if (normalizedPageSize) {
      nextParams.set("pageSize", normalizedPageSize);
    } else {
      nextParams.delete("pageSize");
    }

    nextParams.set("page", "1");
    replaceSearchParams(nextParams);
  }

  function handleResetFilters() {
    const nextParams = new URLSearchParams();
    nextParams.set("page", "1");
    nextParams.set("pageSize", "20");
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
        eyebrow={t("Plans")}
        title={t("Plans")}
        message={t("Loading plans...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        eyebrow={t("Plans")}
        title={t("Plans")}
        message={t("Unable to load plans.")}
      />
    );
  }

  const plans = data?.data || [];
  const hasFilters = hasActiveFilters(queryParams);
  const isEmptyDataset = data?.total === 0;
  const isEmptyCurrentPage = plans.length === 0;
  const activeFilterCount = [
    queryParams.search,
    queryParams.active,
    queryParams.currency,
    queryParams.sort,
    queryParams.order,
  ].filter(Boolean).length;
  const filterSummaryItems = [
    {
      label: t("Search"),
      value: queryParams.search || t("Any plan"),
    },
    {
      label: t("Status"),
      value:
        queryParams.active === "true"
          ? t("Active")
          : queryParams.active === "false"
            ? t("Inactive")
            : t("All statuses"),
    },
    {
      label: t("Currency"),
      value: queryParams.currency ?? t("Any currency"),
    },
    {
      label: t("Sort"),
      value: queryParams.sort ?? t("Default"),
    },
    {
      label: t("Order"),
      value: queryParams.order ?? t("Default"),
    },
    {
      label: t("Page size"),
      value: `${queryParams.pageSize ?? 20} / page`,
    },
  ];

  if (isEmptyDataset && !hasFilters) {
    return (
      <StatePanel
        action={action}
        eyebrow={t("Plans")}
        title={t("Plans")}
        message={t("No plans found yet.")}
      />
    );
  }

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <PageHeader
          action={action}
          eyebrow={t("Plans")}
          title={t("Listing")}
          description={t(
            "Paginated plans listing with backend search, status, currency filters, and URL state.",
          )}
        />

        {isFetching ? (
          <p className="mt-6 text-sm text-slate-600">
            {t("Refreshing plans...")}
          </p>
        ) : null}

        <section className="mt-6 overflow-hidden rounded-[1.25rem] border border-[var(--color-border)] bg-white shadow-[0_14px_38px_rgba(15,23,42,0.04)]">
          <div className="flex flex-col gap-3 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <p className="text-sm font-semibold text-slate-950">
                  {t("Plan filters")}
                </p>
                <span className="hidden h-4 w-px bg-[var(--color-border)] sm:inline-block" />
                {activeFilterCount > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-accent)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)]" />
                    {t("{activeFilterCount} active", { activeFilterCount })}
                  </span>
                ) : (
                  <span className="text-xs font-medium text-slate-600">
                    {t("No active filters")}
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
                {filterSummaryItems.map((item, index) => (
                  <span
                    className="inline-flex items-center gap-x-2"
                    key={item.label}
                  >
                    {index > 0 ? (
                      <span className="text-slate-300">·</span>
                    ) : null}
                    <span>
                      <span className="font-medium text-slate-800">
                        {t("{label}:", { label: item.label })}
                      </span>{" "}
                      {item.value}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            <button
              className="self-start rounded-xl border border-[var(--color-border)] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 lg:self-center"
              onClick={() => setAreFiltersOpen((value) => !value)}
              type="button"
            >
              {areFiltersOpen ? t("Hide filters") : t("Adjust filters")}
            </button>
          </div>

          {areFiltersOpen ? (
            <form
              key={searchParams.toString()}
              className="grid grid-cols-1 gap-3 border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-5 py-4 md:grid-cols-2 xl:grid-cols-6"
              onSubmit={handleFiltersSubmit}
            >
              <div className="space-y-2 xl:col-span-2">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-plan-search"
                >
                  {t("Search")}
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.search ?? ""}
                  id="filter-plan-search"
                  name="search"
                  placeholder={t("Code or name")}
                  type="search"
                />
              </div>

              <div className="space-y-2">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-plan-status"
                >
                  {t("Status")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.active ?? ""}
                  id="filter-plan-status"
                  name="active"
                >
                  <option value="">{t("All statuses")}</option>
                  <option value="true">{t("Active")}</option>
                  <option value="false">{t("Inactive")}</option>
                </select>
              </div>

              <div className="space-y-2">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-plan-currency"
                >
                  {t("Currency")}
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm uppercase text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.currency ?? ""}
                  id="filter-plan-currency"
                  maxLength={3}
                  name="currency"
                  placeholder="EUR"
                  type="text"
                />
              </div>

              <div className="space-y-2">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-plan-sort"
                >
                  {t("Sort by")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.sort ?? ""}
                  id="filter-plan-sort"
                  name="sort"
                >
                  <option value="">{t("Default")}</option>
                  <option value="code">{t("Code")}</option>
                  <option value="name">{t("Name")}</option>
                  <option value="amount">{t("Amount")}</option>
                  <option value="createdAt">{t("Created date")}</option>
                </select>
              </div>

              <div className="space-y-2">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-plan-order"
                >
                  {t("Order")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.order ?? ""}
                  id="filter-plan-order"
                  name="order"
                >
                  <option value="">{t("Default")}</option>
                  <option value="asc">{t("Ascending")}</option>
                  <option value="desc">{t("Descending")}</option>
                </select>
              </div>

              <div className="space-y-2">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-plan-page-size"
                >
                  {t("Page size")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={String(queryParams.pageSize ?? 20)}
                  id="filter-plan-page-size"
                  name="pageSize"
                >
                  {pageSizeOptions.map((option) => (
                    <option key={option} value={option}>
                      {t("{count} / page", { count: option })}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-3 md:col-span-2 xl:col-span-6">
                <button
                  className="rounded-xl bg-[var(--color-accent)] px-3.5 py-2.5 text-sm font-semibold text-white shadow-[0_10px_22px_rgba(79,70,229,0.18)] transition hover:bg-[var(--color-accent-hover)]"
                  type="submit"
                >
                  {t("Apply filters")}
                </button>
                <button
                  className="rounded-xl border border-[var(--color-border)] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                  onClick={handleResetFilters}
                  type="button"
                >
                  {t("Reset")}
                </button>
                <p className="text-sm text-slate-600">
                  {t("{total} plans found. Page {page} of {totalPages}.", {
                    total: data?.total ?? 0,
                    page: data?.page ?? 1,
                    totalPages: data?.totalPages || 1,
                  })}
                </p>
              </div>
            </form>
          ) : null}
        </section>

        {isEmptyCurrentPage ? (
          <p className="mt-8 rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 text-sm text-slate-600">
            {hasFilters
              ? t("No plans match the current filters.")
              : t("No plans on this page.")}
          </p>
        ) : null}

        <div className="mt-8 overflow-hidden rounded-[1.5rem] border border-[var(--color-border)] bg-white">
          <div className="hidden gap-4 grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_110px] border-b border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-600 xl:grid">
            <span>{t("Plan")}</span>
            <span>{t("Product")}</span>
            <span>{t("Pricing")}</span>
            <span>{t("Status")}</span>
            <span className="text-right">{t("Action")}</span>
          </div>

          <ul className="divide-y divide-[var(--color-border)]">
            {plans.map((plan) => {
              return (
                <li
                  className="bg-white px-5 py-4 transition hover:bg-slate-50/80"
                  key={plan.id}
                >
                  <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_110px] xl:items-center">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-950">
                        {plan.name}
                      </p>
                      <p className="mt-1 text-xs uppercase tracking-[0.16em] text-slate-600">
                        {plan.code}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-700">
                        {plan.product.name}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm font-semibold text-slate-950">
                        {formatPricing(plan, i18n)}
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        {t("Every {interval}", {
                          interval: formatInterval(
                            plan.interval,
                            plan.intervalCount,
                            i18n,
                          ),
                        })}
                      </p>
                    </div>

                    <div>
                      <span
                        className={
                          plan.active
                            ? "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700"
                            : "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600"
                        }
                      >
                        {plan.active ? t("Active") : t("Inactive")}
                      </span>
                    </div>

                    <div className="flex xl:justify-end">
                      <Link
                        className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                        href={`/plans/${plan.id}`}
                      >
                        {t("Details")}
                      </Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <PaginationControls
          currentPage={data?.page ?? 1}
          totalPages={data?.totalPages ?? 1}
          displayedResults={plans.length}
          onPageChange={handlePageChange}
        />
      </section>
    </main>
  );
}
