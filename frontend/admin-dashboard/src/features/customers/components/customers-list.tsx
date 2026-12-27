"use client";

import Link from "next/link";
import { FormEvent, ReactNode, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { FilterBar } from "@/components/admin/filter-bar";
import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { StatePanel } from "@/components/admin/state-panel";
import { useGetCustomersQuery } from "@/features/customers/customers-api";
import type { CustomersQueryParams } from "@/features/customers/types";
import { pageSizeOptions } from "@/lib/pagination";
import { parsePositiveInteger } from "@/lib/query-params";

type CustomersListProps = {
  action?: ReactNode;
};

const sortLabels = {
  name: "Name",
  email: "Email",
  createdAt: "Created date",
} as const;

function getQueryParams(searchParams: URLSearchParams): CustomersQueryParams {
  const page = parsePositiveInteger(searchParams.get("page")) ?? 1;
  const pageSize = parsePositiveInteger(searchParams.get("pageSize")) ?? 10;
  const sortBy = searchParams.get("sortBy");
  const order = searchParams.get("order");
  const search = searchParams.get("search")?.trim();

  return {
    page,
    pageSize,
    search: search || undefined,
    sortBy:
      sortBy === "name" || sortBy === "email" || sortBy === "createdAt"
        ? sortBy
        : undefined,
    order: order === "asc" || order === "desc" ? order : undefined,
  };
}

function hasActiveFilters(queryParams: CustomersQueryParams): boolean {
  return Boolean(queryParams.search);
}

export function CustomersList({ action }: CustomersListProps) {
  const { formatDate, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [areFiltersOpen, setAreFiltersOpen] = useState(false);

  const queryParams = getQueryParams(searchParams);
  const { data, error, isLoading, isFetching } =
    useGetCustomersQuery(queryParams);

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
    const normalizedSortBy = String(formData.get("sortBy") ?? "").trim();
    const normalizedOrder = String(formData.get("order") ?? "").trim();
    const normalizedPageSize = String(formData.get("pageSize") ?? "").trim();

    if (normalizedSortBy) {
      nextParams.set("sortBy", normalizedSortBy);
    } else {
      nextParams.delete("sortBy");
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
    nextParams.set("pageSize", "10");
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
        eyebrow={t("Customers")}
        title={t("Customers")}
        message={t("Loading customers...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        eyebrow={t("Customers")}
        title={t("Customers")}
        message={t("Unable to load customers.")}
      />
    );
  }

  const customers = data?.data || [];
  const hasFilters = hasActiveFilters(queryParams);
  const isEmptyDataset = data?.total === 0;
  const isEmptyCurrentPage = customers.length === 0;
  const filters = [
    {
      label: t("Sort"),
      value: queryParams.sortBy && t(sortLabels[queryParams.sortBy]),
    },
    {
      label: t("Order"),
      value:
        queryParams.order &&
        t(queryParams.order === "asc" ? "Ascending" : "Descending"),
    },
  ];

  if (isEmptyDataset && !hasFilters) {
    return (
      <StatePanel
        action={action}
        eyebrow={t("Customers")}
        title={t("Customers")}
        message={t("No customers found yet.")}
      />
    );
  }

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <PageHeader
          action={action}
          eyebrow={t("Customers")}
          title={t("Customers")}
          description={t("Your customers, with their contact details.")}
        />

        {isFetching ? (
          <p className="mt-6 text-sm text-slate-600">
            {t("Refreshing customers...")}
          </p>
        ) : null}

        <FilterBar
          filters={filters}
          isOpen={areFiltersOpen}
          onToggle={() => setAreFiltersOpen((value) => !value)}
          searchLabel={t("Search")}

          searchPlaceholder={t("Name or email")}
        >
          {areFiltersOpen ? (
            <form
              key={searchParams.toString()}
              className="grid grid-cols-1 gap-3 border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-5 py-4 md:grid-cols-2 xl:grid-cols-4"
              onSubmit={handleFiltersSubmit}
            >
              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-customer-sort-by"
                >
                  {t("Sort by")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.sortBy ?? ""}
                  id="filter-customer-sort-by"
                  name="sortBy"
                >
                  <option value="">{t("Default")}</option>
                  <option value="name">{t("Name")}</option>
                  <option value="email">{t("Email")}</option>
                  <option value="createdAt">{t("Created date")}</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-customer-order"
                >
                  {t("Order")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.order ?? ""}
                  id="filter-customer-order"
                  name="order"
                >
                  <option value="">{t("Default")}</option>
                  <option value="asc">{t("Ascending")}</option>
                  <option value="desc">{t("Descending")}</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-customer-page-size"
                >
                  {t("Page size")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={String(queryParams.pageSize ?? 10)}
                  id="filter-customer-page-size"
                  name="pageSize"
                >
                  {pageSizeOptions.map((option) => (
                    <option key={option} value={option}>
                      {t("{count} / page", { count: option })}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 md:col-span-2 xl:col-span-4">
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
                  {t("{total} customers found. Page {page} of {totalPages}.", {
                    total: data?.total ?? 0,
                    page: data?.page ?? 1,
                    totalPages: data?.totalPages || 1,
                  })}
                </p>
              </div>
            </form>
          ) : null}
        </FilterBar>

        {isEmptyCurrentPage ? (
          <p className="mt-8 rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 text-sm text-slate-600">
            {hasFilters
              ? t("No customers match the current filters.")
              : t("No customers on this page.")}
          </p>
        ) : null}

        <div className="mt-8 overflow-hidden rounded-[1.5rem] border border-[var(--color-border)] bg-white">
          <div className="hidden gap-4 grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,0.8fr)_110px] border-b border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-600 xl:grid">
            <span>{t("Customer")}</span>
            <span>{t("Email")}</span>
            <span>{t("Created")}</span>
            <span className="text-right">{t("Action")}</span>
          </div>

          <ul className="divide-y divide-[var(--color-border)]">
            {customers.map((customer) => (
              <li
                className="bg-white px-5 py-4 transition hover:bg-slate-50/80"
                key={customer.id}
              >
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-3 xl:gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_minmax(0,0.8fr)_110px] xl:items-center">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-950">
                      {customer.name}
                    </p>
                    <p className="mt-1 text-xs uppercase tracking-[0.16em] text-slate-600">
                      {t("Customer #{id}", { id: customer.id })}
                    </p>
                  </div>

                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-700">
                      {customer.email}
                    </p>
                  </div>

                  <div>
                    <p className="text-sm font-medium text-slate-700">
                      {formatDate(customer.createdAt)}
                    </p>
                  </div>

                  <div className="flex xl:justify-end">
                    <Link
                      className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                      href={`/customers/${customer.id}`}
                    >
                      {t("Details")}
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <PaginationControls
          currentPage={data?.page ?? 1}
          totalPages={data?.totalPages ?? 1}
          total={data?.total ?? 0}
          onPageChange={handlePageChange}
        />
      </section>
    </main>
  );
}
