"use client";

import Link from "next/link";

import { useI18n } from "@/i18n/i18n";
import { useGetRenewalPreviewQuery } from "@/features/admin-jobs/admin-jobs-api";
import type { BillingPreviewItem } from "@/features/admin-jobs/types";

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
  const { formatMoney, getErrorMessage, t } = useI18n();
  const { data, error, isFetching } = useGetRenewalPreviewQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });

  if (error) {
    return (
      <p className="mt-6 text-sm text-red-700" role="alert">
        {getErrorMessage(error, t("Unable to preview the renewals."))}
      </p>
    );
  }

  if (!data || isFetching) {
    return (
      <p className="mt-6 text-sm text-slate-600">{t("Loading dry run...")}</p>
    );
  }

  const hasCatchUp = data.items.some(({ isCatchUp }) => isCatchUp);

  return (
    <div
      aria-label={t("Dry run")}
      className="mt-6 space-y-4 rounded-[1.25rem] border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950"
      role="group"
    >
      <p className="font-semibold">
        {data.items.length === 0
          ? t("Dry run: no subscription is due.")
          : t(
              "Dry run: {count} subscription to renew. Nothing is written yet.|Dry run: {count} subscriptions to renew. Nothing is written yet.",
              { count: data.items.length },
            )}
      </p>
      {data.totals.map(({ amount, currency, invoices }) => (
        <p key={currency}>
          {t(
            "{count} invoice for a total of {amount}, due {days} days after its issue|{count} invoices for a total of {amount}, due {days} days after their issue",
            {
              count: invoices,
              amount: formatMoney(amount, currency),
              days: data.paymentTermsDays,
            },
          )}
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
              ? t("Running...")
              : hasCatchUp
                ? t("Confirm, including catch-ups")
                : t("Confirm run")}
          </button>
        ) : null}
        <button
          className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isRunning}
          onClick={onClose}
          type="button"
        >
          {t("Close")}
        </button>
      </div>
    </div>
  );
}

function PreviewItem({ item }: { item: BillingPreviewItem }) {
  const { formatDate, formatMoney, t, tApi } = useI18n();
  return (
    <li className="rounded-xl border border-amber-200 bg-white px-4 py-3 text-slate-700">
      <p className="font-semibold text-slate-950">
        <Link
          className="underline"
          href={`/subscriptions/${item.subscriptionId}`}
        >
          {t("Subscription #{subscriptionId}", {
            subscriptionId: item.subscriptionId,
          })}
        </Link>{" "}
        · {t(item.status)}
        {item.isCatchUp ? ` · ${t("Catch-up")}` : ""}
      </p>
      {item.error ? <p className="text-red-700">{tApi(item.error)}</p> : null}
      {item.invoices.map(({ amount, currency, periodEnd, periodStart }) => (
        <p key={periodStart}>
          {formatDate(periodStart)} → {formatDate(periodEnd)} ·{" "}
          {formatMoney(amount, currency)}
        </p>
      ))}
      {item.alreadyBilledPeriods > 0 ? (
        <p>
          {t("{count} period already billed|{count} periods already billed", {
            count: item.alreadyBilledPeriods,
          })}
        </p>
      ) : null}
      {item.hasMore ? <p>{t("More periods remain for a next run.")}</p> : null}
    </li>
  );
}
