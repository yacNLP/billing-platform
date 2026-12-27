"use client";

import Link from "next/link";
import { FormEvent, ReactNode, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { FilterBar } from "@/components/admin/filter-bar";
import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { StatePanel } from "@/components/admin/state-panel";
import { useGetProductsQuery } from "@/features/products/products-api";
import type { ProductsQueryParams } from "@/features/products/types";
import { pageSizeOptions } from "@/lib/pagination";
import { parsePositiveInteger } from "@/lib/query-params";

type ProductsListProps = {
  action?: ReactNode;
};

const sortLabels = {
  name: "Name",
  createdAt: "Created date",
  updatedAt: "Updated date",
} as const;

function getQueryParams(searchParams: URLSearchParams): ProductsQueryParams {
  const page = parsePositiveInteger(searchParams.get("page")) ?? 1;
  const pageSize = parsePositiveInteger(searchParams.get("pageSize")) ?? 20;
  const q = searchParams.get("q")?.trim();
  const isActive = searchParams.get("isActive");
  const sortBy = searchParams.get("sortBy");
  const order = searchParams.get("order");

  return {
    page,
    pageSize,
    q: q || undefined,
    isActive:
      isActive === "true" || isActive === "false" ? isActive : undefined,
    sortBy:
      sortBy === "name" || sortBy === "createdAt" || sortBy === "updatedAt"
        ? sortBy
        : undefined,
    order: order === "asc" || order === "desc" ? order : undefined,
  };
}

function hasActiveFilters(queryParams: ProductsQueryParams): boolean {
  return Boolean(queryParams.q || queryParams.isActive);
}

export function ProductsList({ action }: ProductsListProps) {
  const { formatDate, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [areFiltersOpen, setAreFiltersOpen] = useState(false);

  const queryParams = getQueryParams(searchParams);
  const { data, error, isLoading, isFetching } =
    useGetProductsQuery(queryParams);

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
    const normalizedIsActive = String(formData.get("isActive") ?? "").trim();
    const normalizedSortBy = String(formData.get("sortBy") ?? "").trim();
    const normalizedOrder = String(formData.get("order") ?? "").trim();
    const normalizedPageSize = String(formData.get("pageSize") ?? "").trim();

    if (normalizedIsActive) {
      nextParams.set("isActive", normalizedIsActive);
    } else {
      nextParams.delete("isActive");
    }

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
        eyebrow={t("Products")}
        title={t("Products")}
        message={t("Loading products...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        eyebrow={t("Products")}
        title={t("Products")}
        message={t("Unable to load products.")}
      />
    );
  }

  const products = data?.data || [];
  const hasFilters = hasActiveFilters(queryParams);
  const isEmptyDataset = data?.total === 0;
  const isEmptyCurrentPage = products.length === 0;
  const filters = [
    {
      label: t("Status"),
      value:
        queryParams.isActive === "true"
          ? t("Active")
          : queryParams.isActive === "false"
            ? t("Inactive")
            : undefined,
    },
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
        eyebrow={t("Products")}
        title={t("Products")}
        message={t("No products found yet.")}
      />
    );
  }

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <PageHeader
          action={action}
          eyebrow={t("Products")}
          title={t("Products")}
          description={t("What you sell, each product grouping its plans.")}
        />

        {isFetching ? (
          <p className="mt-6 text-sm text-slate-600">
            {t("Refreshing products...")}
          </p>
        ) : null}

        <FilterBar
          filters={filters}
          isOpen={areFiltersOpen}
          onToggle={() => setAreFiltersOpen((value) => !value)}
          searchLabel={t("Search")}
          searchParam="q"
          searchPlaceholder={t("Product name")}
        >
          {areFiltersOpen ? (
            <form
              key={searchParams.toString()}
              className="grid grid-cols-1 gap-3 border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-5 py-4 md:grid-cols-2 xl:grid-cols-3"
              onSubmit={handleFiltersSubmit}
            >
              <div className="space-y-2">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-product-status"
                >
                  {t("Status")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.isActive ?? ""}
                  id="filter-product-status"
                  name="isActive"
                >
                  <option value="">{t("All statuses")}</option>
                  <option value="true">{t("Active")}</option>
                  <option value="false">{t("Inactive")}</option>
                </select>
              </div>

              <div className="space-y-2">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-product-sort-by"
                >
                  {t("Sort by")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.sortBy ?? ""}
                  id="filter-product-sort-by"
                  name="sortBy"
                >
                  <option value="">{t("Default")}</option>
                  <option value="name">{t("Name")}</option>
                  <option value="createdAt">{t("Created date")}</option>
                  <option value="updatedAt">{t("Updated date")}</option>
                </select>
              </div>

              <div className="space-y-2">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-product-order"
                >
                  {t("Order")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.order ?? ""}
                  id="filter-product-order"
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
                  htmlFor="filter-product-page-size"
                >
                  {t("Page size")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={String(queryParams.pageSize ?? 20)}
                  id="filter-product-page-size"
                  name="pageSize"
                >
                  {pageSizeOptions.map((option) => (
                    <option key={option} value={option}>
                      {t("{count} / page", { count: option })}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-3 md:col-span-2 xl:col-span-3">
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
                  {t("{total} products found. Page {page} of {totalPages}.", {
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
              ? t("No products match the current filters.")
              : t("No products on this page.")}
          </p>
        ) : null}

        <div className="mt-8 overflow-hidden rounded-[1.5rem] border border-[var(--color-border)] bg-white">
          <div className="hidden gap-4 grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,0.7fr)_minmax(0,0.8fr)_110px] border-b border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-600 xl:grid">
            <span>{t("Product")}</span>
            <span>{t("Description")}</span>
            <span>{t("Status")}</span>
            <span>{t("Plans")}</span>
            <span>{t("Created")}</span>
            <span className="text-right">{t("Action")}</span>
          </div>

          <ul className="divide-y divide-[var(--color-border)]">
            {products.map((product) => {
              const linkedPlansCount = product._count.plans;
              const descriptionLabel =
                product.description || t("No description provided.");

              return (
                <li
                  className="bg-white px-5 py-4 transition hover:bg-slate-50/80"
                  key={product.id}
                >
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-3 xl:gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,0.7fr)_minmax(0,0.8fr)_110px] xl:items-center">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-950">
                        {product.name}
                      </p>
                      <p className="mt-1 text-xs uppercase tracking-[0.16em] text-slate-600">
                        {t("Product #{id}", { id: product.id })}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <p className="line-clamp-2 text-sm leading-6 text-slate-600">
                        {descriptionLabel}
                      </p>
                    </div>

                    <div>
                      <span
                        className={
                          product.isActive
                            ? "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700"
                            : "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600"
                        }
                      >
                        {product.isActive ? t("Active") : t("Inactive")}
                      </span>
                    </div>

                    <div>
                      <p className="text-sm font-medium text-slate-700">
                        {linkedPlansCount !== undefined
                          ? linkedPlansCount
                          : t("Loading...")}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm font-medium text-slate-700">
                        {formatDate(product.createdAt)}
                      </p>
                    </div>

                    <div className="flex xl:justify-end">
                      <Link
                        className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                        href={`/products/${product.id}`}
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
          total={data?.total ?? 0}
          onPageChange={handlePageChange}
        />
      </section>
    </main>
  );
}
