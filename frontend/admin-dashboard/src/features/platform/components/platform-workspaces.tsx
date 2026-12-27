"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { FormEvent } from "react";

import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { useGetPlatformWorkspacesQuery } from "@/features/platform/platform-api";
import { PlatformOverview } from "@/features/platform/components/platform-overview";
import { PlanBadge } from "@/features/platform/components/plan-badge";
import type { WorkspaceStatusFilter } from "@/features/platform/types";
import { planStatusLabels } from "@/features/workspace-plan/labels";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { parsePositiveInteger, withFilters } from "@/lib/query-params";

const statusLabels: Record<WorkspaceStatusFilter, MessageKey> = {
  ...planStatusLabels,
  CLOSED: "Closed",
};

function isStatus(value: string | null): value is WorkspaceStatusFilter {
  return value !== null && value in statusLabels;
}

export function PlatformWorkspaces() {
  const { formatDate, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const page = parsePositiveInteger(searchParams.get("page")) ?? 1;
  const search = searchParams.get("search")?.trim() || undefined;
  const status = searchParams.get("status");
  const { data, isError, isFetching } = useGetPlatformWorkspacesQuery(
    { page, search, status: isStatus(status) ? status : undefined },
    { refetchOnMountOrArgChange: true },
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.replace(
      `${pathname}?${withFilters(searchParams, event.currentTarget, ["search", "status"])}`,
      { scroll: false },
    );
  }

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] sm:p-8">
        <PageHeader
          description={t(
            "Who uses RevenueOps, and with which offer. Their customers and invoices stay hidden, unless they give access to the support.",
          )}
          eyebrow={t("Internal administration")}
          title={t("Companies")}
        />

        <PlatformOverview />

        <form
          className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end"
          key={searchParams.toString()}
          onSubmit={handleSubmit}
        >
          <label className="flex-1 space-y-2 text-sm font-medium text-slate-700">
            <span>{t("Name or email")}</span>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-normal text-slate-950"
              defaultValue={search ?? ""}
              maxLength={100}
              name="search"
              type="search"
            />
          </label>
          <label className="space-y-2 text-sm font-medium text-slate-700">
            <span>{t("Status")}</span>
            <select
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-normal text-slate-950"
              defaultValue={status ?? ""}
              name="status"
            >
              <option value="">{t("All statuses")}</option>
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
            type="submit"
          >
            {t("Search")}
          </button>
        </form>

        {isError ? (
          <p className="mt-6 text-sm text-red-700" role="alert">
            {t("Unable to load the companies.")}
          </p>
        ) : null}

        {data ? (
          <div aria-busy={isFetching}>
            <p className="mt-6 text-sm text-slate-600">
              {t("{count} company|{count} companies", { count: data.total })}
            </p>
            <ul className="mt-3 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white">
              {data.data.map(
                ({ closedAt, createdAt, id, name, owner, plan }) => (
                  <li key={id}>
                    <Link
                      className="flex flex-col gap-3 px-5 py-4 transition hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                      href={`/platform/workspaces/${id}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-slate-950">
                          {name}
                        </span>
                        <span className="block truncate text-sm text-slate-600">
                          {owner?.email ?? t("No admin")} ·{" "}
                          {t("Since {date}", { date: formatDate(createdAt) })}
                        </span>
                      </span>
                      <PlanBadge closedAt={closedAt} plan={plan} />
                    </Link>
                  </li>
                ),
              )}
            </ul>
            <PaginationControls
              currentPage={data.page}
              total={data.total}
              onPageChange={(next) => {
                const params = new URLSearchParams(searchParams);
                params.set("page", String(next));
                router.replace(`${pathname}?${params}`, { scroll: false });
              }}
              totalPages={data.totalPages}
            />
          </div>
        ) : null}
      </section>
    </main>
  );
}
