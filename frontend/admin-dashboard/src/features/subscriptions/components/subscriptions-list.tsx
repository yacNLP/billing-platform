"use client";

import Link from "next/link";
import { FormEvent, ReactNode, useState } from "react";
import {
  usePathname,
  useRouter,
  useSearchParams,
} from "next/navigation";

import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { StatePanel } from "@/components/admin/state-panel";
import { CustomerSelect } from "@/features/customers/components/customer-select";
import { useGetCustomerByIdQuery } from "@/features/customers/customers-api";
import { PlanSelect } from "@/features/plans/components/plan-select";
import { useGetPlanByIdQuery } from "@/features/plans/plans-api";
import { formatSubscriptionPricing } from "@/features/subscriptions/pricing";
import type {
  SubscriptionsQueryParams,
  SubscriptionStatus,
} from "@/features/subscriptions/types";
import { useGetSubscriptionsQuery } from "@/features/subscriptions/subscriptions-api";
import { formatDate } from "@/lib/formatters";
import { pageSizeOptions } from "@/lib/pagination";
import { parsePositiveInteger, withFilters } from "@/lib/query-params";

const statusClassNameMap: Record<SubscriptionStatus, string> = {
  ACTIVE:
    "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700",
  CANCELED:
    "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600",
  EXPIRED:
    "inline-flex rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-sm font-medium text-amber-700",
  PAST_DUE:
    "inline-flex rounded-full border border-red-200 bg-red-50 px-3 py-1 text-sm font-medium text-red-700",
  SUSPENDED:
    "inline-flex rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-sm font-medium text-violet-700",
};

type SubscriptionsListProps = {
  action?: ReactNode;
};

function getQueryParams(searchParams: URLSearchParams): SubscriptionsQueryParams {
  const page = parsePositiveInteger(searchParams.get("page")) ?? 1;
  const pageSize = parsePositiveInteger(searchParams.get("pageSize")) ?? 20;
  const status = searchParams.get("status");
  const search = searchParams.get("search")?.trim();

  return {
    page,
    pageSize,
    search: search || undefined,
    customerId: parsePositiveInteger(searchParams.get("customerId")),
    planId: parsePositiveInteger(searchParams.get("planId")),
    status:
      status === "ACTIVE" ||
      status === "CANCELED" ||
      status === "EXPIRED" ||
      status === "PAST_DUE" ||
      status === "SUSPENDED"
        ? status
        : undefined,
  };
}

function hasActiveFilters(queryParams: SubscriptionsQueryParams): boolean {
  return Boolean(queryParams.search || queryParams.status || queryParams.customerId || queryParams.planId);
}

export function SubscriptionsList({ action }: SubscriptionsListProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [areFiltersOpen, setAreFiltersOpen] = useState(false);

  const queryParams = getQueryParams(searchParams);
  const { data, error, isLoading, isFetching } =
    useGetSubscriptionsQuery(queryParams);
  const { data: selectedCustomer } = useGetCustomerByIdQuery(
    queryParams.customerId ?? 0,
    { skip: !queryParams.customerId },
  );
  const { data: selectedPlan } = useGetPlanByIdQuery(queryParams.planId ?? 0, {
    skip: !queryParams.planId,
  });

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
        "planId",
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
        eyebrow="Subscriptions"
        title="Subscriptions"
        message="Loading subscriptions..."
        action={action}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        eyebrow="Subscriptions"
        title="Subscriptions"
        message="Unable to load subscriptions."
        action={action}
      />
    );
  }

  if (!data) {
    return (
      <StatePanel
        eyebrow="Subscriptions"
        title="Subscriptions"
        message="No subscriptions found yet."
        action={action}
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
    queryParams.planId,
  ].filter(Boolean).length;
  const filterSummaryItems = [
    ...(queryParams.search
      ? [{ label: "Search", value: queryParams.search }]
      : []),
    {
      label: "Status",
      value: queryParams.status ?? "All statuses",
    },
    {
      label: "Customer",
      value:
        selectedCustomer?.name ??
        (queryParams.customerId
          ? `Customer ID ${queryParams.customerId}`
          : "All customers"),
    },
    {
      label: "Plan",
      value:
        selectedPlan?.name ??
        (queryParams.planId ? `Plan ID ${queryParams.planId}` : "All plans"),
    },
    {
      label: "Page size",
      value: `${queryParams.pageSize ?? 20} / page`,
    },
  ];

  if (isEmptyDataset && !hasFilters) {
    return (
      <StatePanel
        eyebrow="Subscriptions"
        title="Subscriptions"
        message="No subscriptions found yet."
        action={action}
      />
    );
  }

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <PageHeader
          action={action}
          eyebrow="Subscriptions"
          title="Listing"
          description="Track active, canceled and past due subscriptions."
        />

        {isFetching ? (
          <p className="mt-6 text-sm text-slate-500">
            Refreshing subscriptions...
          </p>
        ) : null}

        <section className="mt-6 rounded-[1.25rem] border border-[var(--color-border)] bg-white shadow-[0_14px_38px_rgba(15,23,42,0.04)]">
          <div className="flex flex-col gap-3 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <p className="text-sm font-semibold text-slate-950">
                  Subscription filters
                </p>
                <span className="hidden h-4 w-px bg-[var(--color-border)] sm:inline-block" />
                {activeFilterCount > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-accent)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)]" />
                    {activeFilterCount} active
                  </span>
                ) : (
                  <span className="text-xs font-medium text-slate-500">
                    No active filters
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
                {filterSummaryItems.map((item, index) => (
                  <span className="inline-flex items-center gap-x-2" key={item.label}>
                    {index > 0 ? (
                      <span className="text-slate-300">·</span>
                    ) : null}
                    <span>
                      <span className="font-medium text-slate-800">
                        {item.label}:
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
              {areFiltersOpen ? "Hide filters" : "Adjust filters"}
            </button>
          </div>

          {areFiltersOpen ? (
            <form
              key={searchParams.toString()}
              className="grid gap-3 rounded-b-[1.25rem] border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-5 py-4 md:grid-cols-2 xl:grid-cols-3"
              onSubmit={handleFiltersSubmit}
            >
              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500"
                  htmlFor="filter-subscription-search"
                >
                  Search
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.search ?? ""}
                  id="filter-subscription-search"
                  maxLength={100}
                  name="search"
                  placeholder="Customer, plan or number"
                  type="search"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500"
                  htmlFor="filter-subscription-status"
                >
                  Status
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={queryParams.status ?? ""}
                  id="filter-subscription-status"
                  name="status"
                >
                  <option value="">All statuses</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="CANCELED">CANCELED</option>
                  <option value="EXPIRED">EXPIRED</option>
                  <option value="PAST_DUE">PAST_DUE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                </select>
              </div>

              <CustomerSelect
                defaultValue={selectedCustomer}
                id="filter-subscription-customer"
                isCompact
                label="Customer"
                name="customerId"
                placeholder="All customers"
              />

              <PlanSelect
                defaultValue={selectedPlan}
                id="filter-subscription-plan"
                isCompact
                label="Plan"
                name="planId"
                placeholder="All plans"
              />

              <div className="space-y-1.5">
                <label
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500"
                  htmlFor="filter-subscription-page-size"
                >
                  Page size
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
                  defaultValue={String(queryParams.pageSize ?? 20)}
                  id="filter-subscription-page-size"
                  name="pageSize"
                >
                  {pageSizeOptions.map((option) => (
                    <option key={option} value={option}>
                      {option} / page
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 md:col-span-2 xl:col-span-3">
                <button
                  className="rounded-xl bg-[var(--color-accent)] px-3.5 py-2.5 text-sm font-semibold text-white shadow-[0_10px_22px_rgba(79,70,229,0.18)] transition hover:bg-[var(--color-accent-hover)]"
                  type="submit"
                >
                  Apply filters
                </button>
                <button
                  className="rounded-xl border border-[var(--color-border)] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                  onClick={handleResetFilters}
                  type="button"
                >
                  Reset
                </button>
                <p className="text-sm text-slate-500">
                  {data.total} subscriptions found. Page {data.page} of{" "}
                  {data.totalPages || 1}.
                </p>
              </div>
            </form>
          ) : null}
        </section>

        {isEmptyCurrentPage ? (
          <p className="mt-8 rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 text-sm text-slate-600">
            {hasFilters
              ? "No subscriptions match the current filters."
              : "No subscriptions on this page."}
          </p>
        ) : null}

        <div className="mt-8 overflow-hidden rounded-[1.5rem] border border-[var(--color-border)] bg-white">
          <div className="hidden gap-4 grid-cols-[minmax(0,1.25fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,0.7fr)_110px] border-b border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 xl:grid">
            <span>Plan</span>
            <span>Customer</span>
            <span>Price</span>
            <span>Current period</span>
            <span>Status</span>
            <span className="text-right">Action</span>
          </div>

          <ul className="divide-y divide-[var(--color-border)]">
          {data.data.map((subscription) => {
            const { customer, plan } = subscription;
            const customerLabel = `${customer.name} · ${customer.email}`;
            const planLabel = `${plan.name} · ${plan.code}`;
            const priceSnapshot = formatSubscriptionPricing(subscription);
            const currentPeriod = `${formatDate(
              subscription.currentPeriodStart,
            )} → ${formatDate(subscription.currentPeriodEnd)}`;

            return (
              <li
                className="bg-white px-5 py-4 transition hover:bg-slate-50/80"
                key={subscription.id}
              >
                <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,0.7fr)_110px] xl:items-center">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-950">
                      {planLabel}
                    </p>
                    <p className="mt-1 text-xs uppercase tracking-[0.16em] text-slate-500">
                      Subscription #{subscription.id}
                    </p>
                  </div>

                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-700">
                      {customerLabel}
                    </p>
                  </div>

                  <div>
                    <p className="text-sm font-semibold text-slate-950">
                      {priceSnapshot}
                    </p>
                  </div>

                  <div>
                    <p className="text-sm font-medium text-slate-700">
                      {currentPeriod}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className={statusClassNameMap[subscription.status]}>
                      {subscription.status}
                    </span>
                    {subscription.isUpcoming ? (
                      <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700">
                        Not started yet
                      </span>
                    ) : null}
                    {subscription.isReplaced ? (
                      <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                        Replaced
                      </span>
                    ) : null}
                    {subscription.cancelAtPeriodEnd ? (
                      <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700 xl:hidden">
                        Scheduled cancellation
                      </span>
                    ) : null}
                  </div>

                  <div className="flex xl:justify-end">
                    <Link
                      className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                      href={`/subscriptions/${subscription.id}`}
                    >
                      Details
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
