import { formatDebts } from "@/features/subscriptions/debts";
import type { ReplacementPreview } from "@/features/subscriptions/types";
import { formatDate } from "@/lib/formatters";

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
  return (
    <section className="rounded-[1.5rem] border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-950">
      <h3 className="text-lg font-semibold tracking-tight">
        This replaces a subscription to the same product
      </h3>
      <ul className="mt-3 space-y-3">
        {preview.subscriptions.map((subscription) => (
          <li key={subscription.id}>
            <p className="font-semibold">
              Subscription #{subscription.id} · {subscription.planName} ·{" "}
              {subscription.status}
            </p>
            <p>
              Canceled for good: it can never be reactivated. Its current period
              ends on {formatDate(subscription.currentPeriodEnd)}.
            </p>
            <p>
              Remaining due: {formatDebts(subscription.outstanding)}. It stays
              payable.
            </p>
            {subscription.unbilledPeriods > 0 ? (
              <p className="font-semibold">
                {subscription.unbilledPeriods} period
                {subscription.unbilledPeriods > 1 ? "s" : ""} already started
                will never be billed. Run the renewal job first to bill{" "}
                {subscription.unbilledPeriods > 1 ? "them" : "it"}.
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
        I confirm this replacement
      </label>
    </section>
  );
}
