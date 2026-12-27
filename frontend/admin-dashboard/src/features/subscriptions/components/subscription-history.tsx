"use client";

import Link from "next/link";

import type { MessageKey } from "@/i18n/create-i18n";
import { resolutionLabels } from "@/features/invoices/regularization-labels";
import { useI18n } from "@/i18n/i18n";
import { auditLogActionLabels } from "@/features/audit-logs/labels";
import { useGetSubscriptionHistoryQuery } from "@/features/subscriptions/subscriptions-api";
import type { SuspensionEndReason } from "@/features/subscriptions/types";

const endReasonLabels: Record<SuspensionEndReason, MessageKey> = {
  RESUMED: "Resumed",
  CANCELED: "Canceled",
  EXPIRED: "Expired",
  REPLACED: "Replaced",
};

export function SubscriptionHistory({ id }: { id: number }) {
  const { formatDateTime, t } = useI18n();
  const { data, error, isLoading } = useGetSubscriptionHistoryQuery(id);

  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <h3 className="text-xl font-semibold tracking-tight text-slate-950">
        {t("History")}
      </h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        {t("Suspensions and status changes, newest first.")}
      </p>

      {isLoading ? (
        <p className="mt-5 text-sm text-slate-600">{t("Loading history...")}</p>
      ) : null}
      {error ? (
        <p className="mt-5 text-sm text-red-700" role="alert">
          {t("Unable to load the history.")}
        </p>
      ) : null}

      {data && data.suspensions.length > 0 ? (
        <ul
          aria-label={t("Suspensions")}
          className="mt-5 divide-y divide-violet-100 rounded-[1.25rem] border border-violet-200 bg-white"
        >
          {data.suspensions.map((suspension) => (
            <li className="space-y-1 px-4 py-3 text-sm" key={suspension.id}>
              <p className="font-semibold text-slate-950">
                {t("Suspended {suspendedAt} →", {
                  suspendedAt: formatDateTime(suspension.suspendedAt),
                })}{" "}
                {suspension.endedAt && suspension.endReason
                  ? `${t(endReasonLabels[suspension.endReason]).toLowerCase()} ${formatDateTime(suspension.endedAt)}`
                  : t("in progress")}
              </p>
              {[suspension.suspendNote, suspension.endNote].map(
                (note, index) =>
                  note ? (
                    <p className="text-slate-600" key={index}>
                      {note}
                    </p>
                  ) : null,
              )}
              {suspension.regularizations.map((regularization) => (
                <p className="text-slate-600" key={regularization.id}>
                  <Link
                    className="font-medium text-slate-950 underline"
                    href={`/invoices/${regularization.invoice.id}`}
                  >
                    {regularization.invoice.invoiceNumber}
                  </Link>{" "}
                  ·{" "}
                  {regularization.resolution
                    ? t(resolutionLabels[regularization.resolution])
                    : t("waiting for a decision")}
                </p>
              ))}
            </li>
          ))}
        </ul>
      ) : null}

      {data ? (
        <ul
          aria-label={t("Status changes")}
          className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white"
        >
          {data.events.map((event) => (
            <li
              className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:justify-between"
              key={event.id}
            >
              <span className="font-semibold text-slate-950">
                {t(auditLogActionLabels[event.action])}
                {event.statusBefore &&
                event.statusAfter &&
                event.statusBefore !== event.statusAfter ? (
                  <span className="font-normal text-slate-600">
                    {" "}
                    · {t(event.statusBefore)} → {t(event.statusAfter)}
                  </span>
                ) : null}
              </span>
              <span className="text-slate-600">
                {formatDateTime(event.effectiveAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
