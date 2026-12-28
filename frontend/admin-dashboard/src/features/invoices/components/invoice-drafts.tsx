"use client";

import {
  type InvoiceDraft,
  useGetInvoiceDraftsQuery,
} from "@/features/invoices/invoice-drafts-api";
import { useI18n } from "@/i18n/i18n";

/** The one-off invoices to finish. Shown only when there are some. */
export function InvoiceDrafts({
  onOpen,
}: {
  onOpen: (draft: InvoiceDraft) => void;
}) {
  const { formatDate, formatMoney, t } = useI18n();
  const { data: drafts = [] } = useGetInvoiceDraftsQuery();

  if (drafts.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="invoice-drafts-title"
      className="mt-6 rounded-[1.5rem] border border-dashed border-slate-300 bg-[var(--color-surface)] p-5"
    >
      <h3
        className="text-base font-semibold text-slate-950"
        id="invoice-drafts-title"
      >
        {t("Drafts ({count})", { count: drafts.length })}
      </h3>
      <p className="mt-1 text-sm text-slate-600">
        {t("Not issued yet: no number, and nothing is due.")}
      </p>
      <ul className="mt-3 max-h-80 divide-y divide-[var(--color-border)] overflow-y-auto">
        {drafts.map((draft) => (
          <li
            className="flex flex-wrap items-center justify-between gap-3 py-3"
            key={draft.id}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-900">
                {draft.customer.name}
              </p>
              <p className="truncate text-xs text-slate-600">
                {draft.lines[0]?.description ?? t("No line yet")} ·{" "}
                {t("changed on {date}", { date: formatDate(draft.updatedAt) })}
              </p>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-sm font-semibold text-slate-950">
                {formatMoney(draft.totals.amount, draft.currency)}
              </span>
              <button
                className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                onClick={() => onOpen(draft)}
                type="button"
              >
                {t("Open draft")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
