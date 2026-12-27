"use client";

import Link from "next/link";
import { FormEvent, ReactNode, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { StatePanel } from "@/components/admin/state-panel";
import { CustomerSelect } from "@/features/customers/components/customer-select";
import { useGetCustomerByIdQuery } from "@/features/customers/customers-api";
import type {
  InvoiceStatus,
  InvoicesQueryParams,
} from "@/features/invoices/types";
import { useGetInvoicesQuery } from "@/features/invoices/invoices-api";
import {
  getBalance,
  getRemainingAmount,
} from "@/features/invoices/remaining-amount";
import { SubscriptionSelect } from "@/features/subscriptions/components/subscription-select";
import { useGetSubscriptionByIdQuery } from "@/features/subscriptions/subscriptions-api";
import { pageSizeOptions } from "@/lib/pagination";
import { parsePositiveInteger, withFilters } from "@/lib/query-params";

const statusClassNameMap: Record<InvoiceStatus, string> = {
  ISSUED:
    "inline-flex rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-sm font-medium text-sky-700",
  PAID: "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700",
  VOID: "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600",
  OVERDUE:
    "inline-flex rounded-full border border-red-200 bg-red-50 px-3 py-1 text-sm font-medium text-red-700",
};

type InvoicesListProps = {
  action?: ReactNode;
};

function getQueryParams(searchParams: URLSearchParams): InvoicesQueryParams {
  const page = parsePositiveInteger(searchParams.get("page")) ?? 1;
  const pageSize = parsePositiveInteger(searchParams.get("pageSize")) ?? 20;
  const status = searchParams.get("status");
  const search = searchParams.get("search")?.trim();

  return {
    page,
    pageSize,
    search: search || undefined,
    status:
      status === "ISSUED" ||
      status === "PAID" ||
      status === "VOID" ||
      status === "OVERDUE"
        ? status
        : undefined,
    customerId: parsePositiveInteger(searchParams.get("customerId")),
    subscriptionId: parsePositiveInteger(searchParams.get("subscriptionId")),
  };
}

function hasActiveFilters(queryParams: InvoicesQueryParams): boolean {
  return Boolean(
    queryParams.search ||
    queryParams.status ||
    queryParams.customerId ||
    queryParams.subscriptionId,
  );
}

export function InvoicesList({ action }: InvoicesListProps) {
  const { formatDate, formatMoney, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [areFiltersOpen, setAreFiltersOpen] = useState(false);

  const queryParams = getQueryParams(searchParams);
  const { data, error, isLoading, isFetching } =
    useGetInvoicesQuery(queryParams);
  const { data: selectedCustomer } = useGetCustomerByIdQuery(
    queryParams.customerId ?? 0,
    { skip: !queryParams.customerId },
  );
  const { data: selectedSubscription } = useGetSubscriptionByIdQuery(
    queryParams.subscriptionId ?? 0,
    { skip: !queryParams.subscriptionId },
  );

  function replaceSearchParams(nextParams: URLSearchParams) {
    const queryString = nextParams.toString();
    router.replace(queryString ? `${pathname}?${queryString}` : pathname, {
      scroll: false,
    });
  }

  function handleFiltersSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    replaceSearchParams(
      withFilters(searchParams, event.currentTarget, [
        "search",
        "status",
        "customerId",
        "subscriptionId",
        "pageSize",
      ]),
    );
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
        action={action}
        eyebrow={t("Invoices")}
        title={t("Invoices")}
        message={t("Loading invoices...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        action={action}
        eyebrow={t("Invoices")}
        title={t("Invoices")}
        message={t("Unable to load invoices.")}
      />
    );
  }

  if (!data) {
    return (
      <StatePanel
        action={action}
        eyebrow={t("Invoices")}
        title={t("Invoices")}
        message={t("No invoices found yet.")}
      />
    );
  }

  const hasFilters = hasActiveFilters(queryParams);
  const isEmptyDataset = data.total === 0;
  const isEmptyCurrentPage = data.data.length === 0;
  const activeFilterCount = [
    queryParams.search,
    queryParams.status,
    queryParams.customerId,
    queryParams.subscriptionId,
  ].filter(Boolean).length;
  const filterSummaryItems = [
    ...(queryParams.search
      ? [{ label: t("Search"), value: queryParams.search }]
      : []),
    {
      label: t("Status"),
      value: queryParams.status ?? t("All statuses"),
    },
    {
      label: t("Customer"),
      value:
        selectedCustomer?.name ??
        (queryParams.customerId
          ? t("Customer ID {customerId}", {
              customerId: queryParams.customerId,
            })
          : t("All customers")),
    },
    {
      label: t("Subscription"),
      value: selectedSubscription
        ? t("Subscription #{id} · {name}", {
            id: selectedSubscription.id,
            name: selectedSubscription.customer.name,
          })
        : queryParams.subscriptionId
          ? t("Subscription ID {subscriptionId}", {
              subscriptionId: queryParams.subscriptionId,
            })
          : t("All subscriptions"),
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
        eyebrow={t("Invoices")}
        title={t("Invoices")}
        message={t("No invoices found yet.")}
      />
    );
  }

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <PageHeader
          action={action}
          eyebrow={t("Invoices")}
          title={t("Listing")}
          description={t("Follow what is billed, collected and overdue.")}
        />

        {isFetching ? (
          <p className="mt-6 text-sm text-slate-600">
            {t("Refreshing invoices...")}
          </p>
        ) : null}

        <section className="mt-6 rounded-[1.25rem] border border-[var(--color-border)] bg-white shadow-[0_14px_38px_rgba(15,23,42,0.04)]">
          <div className="flex flex-col gap-3 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <p className="text-sm font-semibold text-slate-950">
                  {t("Invoice filters")}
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
              className="grid grid-cols-1 gap-3 rounded-b-[1.25rem] border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-5 py-4 md:grid-cols-2 xl:grid-cols-3"
              onSubmit={handleFiltersSubmit}
            >
              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-invoice-search"
                >
                  {t("Search")}
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.search ?? ""}
                  id="filter-invoice-search"
                  maxLength={100}
                  name="search"
                  placeholder={t("Number or customer")}
                  type="search"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-invoice-status"
                >
                  {t("Status")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.status ?? ""}
                  id="filter-invoice-status"
                  name="status"
                >
                  <option value="">{t("All statuses")}</option>
                  <option value="ISSUED">{t("ISSUED")}</option>
                  <option value="PAID">{t("PAID")}</option>
                  <option value="VOID">{t("VOID")}</option>
                  <option value="OVERDUE">{t("OVERDUE")}</option>
                </select>
              </div>

              <CustomerSelect
                defaultValue={selectedCustomer}
                id="filter-invoice-customer"
                isCompact
                label={t("Customer")}
                name="customerId"
                placeholder={t("All customers")}
              />

              <SubscriptionSelect
                defaultValue={selectedSubscription}
                id="filter-invoice-subscription"
                isCompact
                label={t("Subscription")}
                name="subscriptionId"
                placeholder={t("All subscriptions")}
              />

              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-600"
                  htmlFor="filter-invoice-page-size"
                >
                  {t("Page size")}
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={String(queryParams.pageSize ?? 20)}
                  id="filter-invoice-page-size"
                  name="pageSize"
                >
                  {pageSizeOptions.map((option) => (
                    <option key={option} value={option}>
                      {t("{count} / page", { count: option })}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 md:col-span-2 xl:col-span-3">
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
                  {t("{total} invoices found. Page {page} of {totalPages}.", {
                    total: data.total,
                    page: data.page,
                    totalPages: data.totalPages || 1,
                  })}
                </p>
              </div>
            </form>
          ) : null}
        </section>

        {isEmptyCurrentPage ? (
          <p className="mt-8 rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 text-sm text-slate-600">
            {hasFilters
              ? t("No invoices match the current filters.")
              : t("No invoices on this page.")}
          </p>
        ) : null}

        <div className="mt-8 overflow-hidden rounded-[1.5rem] border border-[var(--color-border)] bg-white">
          <div className="hidden gap-4 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.7fr)_110px] border-b border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-600 xl:grid">
            <span>{t("Invoice")}</span>
            <span>{t("Customer")}</span>
            <span>{t("Amount")}</span>
            <span>{t("Due date")}</span>
            <span>{t("Status")}</span>
            <span className="text-right">{t("Action")}</span>
          </div>

          <ul className="divide-y divide-[var(--color-border)]">
            {data.data.map((invoice) => {
              const customerLabel = `${invoice.customer.name} · ${invoice.customer.email}`;
              const subscriptionLabel = t(
                "Subscription #{subscriptionId} · {name}",
                {
                  subscriptionId: invoice.subscriptionId,
                  name: invoice.subscription.plan.name,
                },
              );
              const remainingAmount = getRemainingAmount(invoice);
              const balance = getBalance(invoice);

              return (
                <li
                  className="bg-white px-5 py-4 transition hover:bg-slate-50/80"
                  key={invoice.id}
                >
                  <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.7fr)_110px] xl:items-center">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-950">
                        {invoice.invoiceNumber}
                      </p>
                      <p className="mt-1 text-xs uppercase tracking-[0.16em] text-slate-600">
                        {t("Invoice #{id}", { id: invoice.id })}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-700">
                        {customerLabel}
                      </p>
                      <p className="mt-1 text-xs uppercase tracking-[0.16em] text-slate-600">
                        {subscriptionLabel}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm font-semibold text-slate-950">
                        {t("Due {amountDue}", {
                          amountDue: formatMoney(
                            invoice.amountDue,
                            invoice.currency,
                          ),
                        })}
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        {balance < 0
                          ? t("To give back {amount}", {
                              amount: formatMoney(-balance, invoice.currency),
                            })
                          : t("Remaining {remainingAmount}", {
                              remainingAmount: formatMoney(
                                remainingAmount,
                                invoice.currency,
                              ),
                            })}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm font-medium text-slate-700">
                        {formatDate(invoice.dueAt)}
                      </p>
                    </div>

                    <div>
                      <span className={statusClassNameMap[invoice.status]}>
                        {t(invoice.status)}
                      </span>
                    </div>

                    <div className="flex xl:justify-end">
                      <Link
                        className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                        href={`/invoices/${invoice.id}`}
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
          currentPage={data.page}
          totalPages={data.totalPages}
          displayedResults={data.data.length}
          onPageChange={handlePageChange}
        />
      </section>
    </main>
  );
}
