"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { PaginationControls } from "@/components/admin/pagination-controls";
import { useGetJobRunsQuery } from "@/features/admin-jobs/admin-jobs-api";
import { jobLabels, jobStatusLabels } from "@/features/admin-jobs/labels";
import type { JobRun } from "@/features/admin-jobs/types";

const REFRESH_MS = 5000;

/** The journal of the jobs, run by an admin or by the schedule. */
export function JobRuns() {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [areFailedOnly, setAreFailedOnly] = useState(false);
  const [isWaiting, setIsWaiting] = useState(false);
  const { data, isError } = useGetJobRunsQuery(
    { page, pageSize: 10, status: areFailedOnly ? "FAILED" : undefined },
    {
      pollingInterval: isWaiting ? REFRESH_MS : 0,
      skipPollingIfUnfocused: true,
    },
  );
  const hasUnfinished = data?.data.some(isUnfinished) ?? false;

  if (hasUnfinished !== isWaiting) {
    setIsWaiting(hasUnfinished);
  }

  return (
    <section
      aria-labelledby="job-runs-title"
      className="rounded-[1.75rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)] sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          className="text-2xl font-semibold tracking-tight text-slate-950"
          id="job-runs-title"
        >
          {t("Journal")}
        </h2>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input
            checked={areFailedOnly}
            onChange={(event) => {
              setAreFailedOnly(event.target.checked);
              setPage(1);
            }}
            type="checkbox"
          />
          {t("Failures only")}
        </label>
      </div>

      {isError ? (
        <p className="mt-5 text-sm text-red-700" role="alert">
          {t("Unable to load the journal.")}
        </p>
      ) : !data ? (
        <p className="mt-5 text-sm text-slate-600">
          {t("Loading the journal...")}
        </p>
      ) : data.total === 0 ? (
        <p className="mt-5 text-sm text-slate-600">{t("No run yet.")}</p>
      ) : (
        <>
          <ul className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)]">
            {data.data.map((run) => (
              <RunItem key={run.id} run={run} />
            ))}
          </ul>
          <PaginationControls
            currentPage={data.page}
            displayedResults={data.data.length}
            onPageChange={setPage}
            totalPages={data.totalPages}
          />
        </>
      )}
    </section>
  );
}

const statusClassNames: Record<JobRun["status"], string> = {
  QUEUED: "border-slate-200 bg-slate-100 text-slate-700",
  RUNNING: "border-blue-200 bg-blue-50 text-blue-800",
  SUCCEEDED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  FAILED: "border-red-200 bg-red-50 text-red-800",
};

function RunItem({ run }: { run: JobRun }) {
  const { formatDateTime, t, tApi } = useI18n();
  return (
    <li className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-semibold text-slate-950">{t(jobLabels[run.job])}</p>
        <p className="text-slate-600">
          {formatDateTime(run.startedAt ?? run.createdAt)} ·{" "}
          {run.trigger === "SCHEDULE" ? t("Scheduled") : t("By an admin")}
        </p>
        {run.error ? <p className="text-red-700">{tApi(run.error)}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
        {isUnfinished(run) ? null : (
          <p className="text-slate-600">
            {t("{updated} updated · {failed} failed", {
              updated: run.updated,
              failed: run.failed,
            })}
          </p>
        )}
        <span
          className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusClassNames[run.status]}`}
        >
          {t(jobStatusLabels[run.status])}
        </span>
      </div>
    </li>
  );
}

function isUnfinished({ status }: JobRun): boolean {
  return status === "QUEUED" || status === "RUNNING";
}
