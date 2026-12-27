"use client";

import Link from "next/link";

import { useGetRenewalPreviewQuery } from "@/features/admin-jobs/admin-jobs-api";
import type { BillingPreviewItem } from "@/features/admin-jobs/types";
import { getErrorMessage } from "@/lib/api-error";
import { formatDate } from "@/lib/formatters";
import { formatMoney } from "@/lib/money";

type RenewalPreviewProps = {
  isRunning: boolean;
  onClose: () => void;
  onConfirm: (confirmation: string) => void;
};

/** Dry run of the renewals, needed to bill several missed periods at once. */
export function RenewalPreview({
  isRunning,
  onClose,
  onConfirm,
}: RenewalPreviewProps) {
  const { data, error, isFetching } = useGetRenewalPreviewQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });

  if (error) {
    return (
      <p className="mt-6 text-sm text-red-700" role="alert">
        {getErrorMessage(error, "Unable to preview the renewals.")}
      </p>
    );
  }

  if (!data || isFetching) {
    return <p className="mt-6 text-sm text-slate-600">Loading dry run...</p>;
  }

  const hasCatchUp = data.items.some(({ isCatchUp }) => isCatchUp);

  return (
    <div
      aria-label="Dry run"
      className="mt-6 space-y-4 rounded-[1.25rem] border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"
      role="group"
    >
      <p className="font-semibold">
        {data.items.length === 0
          ? "Dry run: no subscription is due."
          : `Dry run: ${data.items.length} subscription(s) to renew. Nothing is written yet.`}
      </p>
      {data.totals.map(({ amount, currency, invoices }) => (
        <p key={currency}>
          {invoices} invoice(s) for a total of {formatMoney(amount, currency)},
          due {data.paymentTermsDays} day(s) after their issue
        </p>
      ))}
      <ul className="max-h-80 space-y-3 overflow-y-auto">
        {data.items.map((item) => (
          <PreviewItem item={item} key={item.subscriptionId} />
        ))}
      </ul>

      <div className="flex flex-col gap-3 sm:flex-row">
        {data.items.length > 0 ? (
          <button
            className="rounded-xl bg-amber-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isRunning}
            onClick={() => onConfirm(data.confirmation)}
            type="button"
          >
            {isRunning
              ? "Running..."
              : hasCatchUp
                ? "Confirm, including catch-ups"
                : "Confirm run"}
          </button>
        ) : null}
        <button
          className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isRunning}
          onClick={onClose}
          type="button"
        >
          Close
        </button>
      </div>
    </div>
  );
}

function PreviewItem({ item }: { item: BillingPreviewItem }) {
  return (
    <li className="rounded-xl border border-amber-200 bg-white px-4 py-3 text-slate-700">
      <p className="font-semibold text-slate-950">
        <Link
          className="underline"
          href={`/subscriptions/${item.subscriptionId}`}
        >
          Subscription #{item.subscriptionId}
        </Link>{" "}
        · {item.status}
        {item.isCatchUp ? " · Catch-up" : ""}
      </p>
      {item.error ? <p className="text-red-700">{item.error}</p> : null}
      {item.invoices.map(({ amount, currency, periodEnd, periodStart }) => (
        <p key={periodStart}>
          {formatDate(periodStart)} → {formatDate(periodEnd)} ·{" "}
          {formatMoney(amount, currency)}
        </p>
      ))}
      {item.alreadyBilledPeriods > 0 ? (
        <p>{item.alreadyBilledPeriods} period(s) already billed</p>
      ) : null}
      {item.hasMore ? <p>More periods remain for a next run.</p> : null}
    </li>
  );
}
