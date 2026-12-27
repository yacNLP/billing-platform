"use client";

import Link from "next/link";
import { useState } from "react";

import { PageHeader } from "@/components/admin/page-header";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { getActionLabel } from "@/features/platform/labels";
import { useGetPlatformActionsQuery } from "@/features/platform/platform-api";
import { useI18n } from "@/i18n/i18n";

export function PlatformActions() {
  const { formatDateTime, t } = useI18n();
  const [page, setPage] = useState(1);
  const { data, isError } = useGetPlatformActionsQuery(
    { page },
    { refetchOnMountOrArgChange: true },
  );

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] sm:p-8">
        <PageHeader
          description={t(
            "Everything that the staff of RevenueOps did here. It cannot be changed.",
          )}
          eyebrow={t("Internal administration")}
          title={t("Journal")}
        />
        {isError ? (
          <p className="mt-6 text-sm text-red-700" role="alert">
            {t("Unable to load the journal.")}
          </p>
        ) : null}
        {data?.total === 0 ? (
          <p className="mt-6 text-sm text-slate-600">{t("Nothing yet.")}</p>
        ) : null}
        {data?.total ? (
          <>
            <ul className="mt-6 divide-y divide-[var(--color-border)]">
              {data.data.map((entry) => (
                <li className="py-4 text-sm" key={entry.id}>
                  <p className="font-medium text-slate-950">
                    {t(getActionLabel(entry.action))}
                    {entry.tenant ? (
                      <>
                        {" · "}
                        <Link
                          className="text-[var(--color-accent)] hover:underline"
                          href={`/platform/workspaces/${entry.tenant.id}`}
                        >
                          {entry.tenant.name}
                        </Link>
                      </>
                    ) : null}
                  </p>
                  <p className="mt-1 text-slate-600">
                    {formatDateTime(entry.createdAt)} · {entry.staffUser.email}
                    {entry.reason ? ` · ${entry.reason}` : ""}
                  </p>
                </li>
              ))}
            </ul>
            <PaginationControls
              currentPage={data.page}
              displayedResults={data.data.length}
              onPageChange={setPage}
              totalPages={data.totalPages}
            />
          </>
        ) : null}
      </section>
    </main>
  );
}
