"use client";

import { useI18n } from "@/i18n/i18n";
import { formatDebts } from "@/features/subscriptions/debts";
import type { ReplacementPreview } from "@/features/subscriptions/types";

type ReplacementNoticeProps = {
  isConfirmed: boolean;
  onConfirmedChange: (isConfirmed: boolean) => void;
  preview: ReplacementPreview;
};

/** What creating the subscription would do to those the customer already has. */
export function ReplacementNotice({
  isConfirmed,
  onConfirmedChange,
  preview,
}: ReplacementNoticeProps) {
  const i18n = useI18n();
  const { formatDate, t } = i18n;
  return (
    <section className="rounded-[1.5rem] border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950">
      <h3 className="text-lg font-semibold tracking-tight">
        {t("This replaces a subscription to the same product")}
      </h3>
      <ul className="mt-3 space-y-3">
        {preview.subscriptions.map((subscription) => (
          <li key={subscription.id}>
            <p className="font-semibold">
              {t("Subscription #{id} · {planName} · {status}", {
                id: subscription.id,
                planName: subscription.planName,
                status: t(subscription.status),
              })}
            </p>
            <p>
              {t(
                "Canceled for good: it can never be reactivated. Its current period ends on {currentPeriodEnd}.",
                { currentPeriodEnd: formatDate(subscription.currentPeriodEnd) },
              )}
            </p>
            <p>
              {t("Remaining due: {outstanding}. It stays payable.", {
                outstanding: formatDebts(subscription.outstanding, i18n),
              })}
            </p>
            {subscription.unbilledPeriods > 0 ? (
              <p className="font-semibold">
                {t(
                  "{count} period already started will never be billed. Run the renewal job first to bill it.|{count} periods already started will never be billed. Run the renewal job first to bill them.",
                  { count: subscription.unbilledPeriods },
                )}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <label className="mt-4 flex items-center gap-3 font-medium">
        <input
          checked={isConfirmed}
          className="h-4 w-4 rounded border border-amber-300"
          onChange={(event) => onConfirmedChange(event.target.checked)}
          type="checkbox"
        />
        {t("I confirm this replacement")}
      </label>
    </section>
  );
}
