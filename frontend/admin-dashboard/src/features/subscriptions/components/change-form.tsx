"use client";

import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";

import {
  FormError,
  FormField,
  SelectField,
} from "@/components/admin/form-field";
import { PlanSelect } from "@/features/plans/components/plan-select";
import { formatInterval } from "@/features/plans/pricing";
import type { Plan } from "@/features/plans/types";
import { formatSubscriptionPricing } from "@/features/subscriptions/pricing";
import {
  useChangeSubscriptionMutation,
  useLazyGetChangePreviewQuery,
} from "@/features/subscriptions/subscriptions-api";
import type {
  ChangeParams,
  ChangePreview,
  Subscription,
} from "@/features/subscriptions/types";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { isConflict } from "@/lib/api-error";

type ChangeFormProps = {
  onSaved: (message: string) => void;
  subscription: Subscription;
};

type Previewed = { params: ChangeParams; data: ChangePreview };

/** A change is always confirmed on its consequences. */
export function ChangeForm({ onSaved, subscription }: ChangeFormProps) {
  const i18n = useI18n();
  const { formatDate, getErrorMessage, t } = i18n;
  const { id } = subscription;
  const [plan, setPlan] = useState<Plan | null>(null);
  const [quantity, setQuantity] = useState(String(subscription.quantity));
  const [chosenWhen, setWhen] = useState<ChangeParams["when"] | null>(null);
  const [previewed, setPreviewed] = useState<Previewed | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [getPreview, { isFetching }] = useLazyGetChangePreviewQuery();
  const [change, { isLoading: isSaving }] = useChangeSubscriptionMutation();
  const isTrialOrUpcoming =
    subscription.isUpcoming ||
    (subscription.trialEnd !== null &&
      subscription.currentPeriodEnd <= subscription.trialEnd);
  const hasOtherInterval =
    plan !== null &&
    (plan.interval !== subscription.intervalSnapshot ||
      plan.intervalCount !== subscription.intervalCountSnapshot);
  const canStartNow = !hasOtherInterval || isTrialOrUpcoming;
  const canWait = !subscription.cancelAtPeriodEnd;
  // Nothing is billed at once before the first paid period.
  const when =
    !canStartNow || (canWait && !isTrialOrUpcoming && chosenWhen !== "NOW")
      ? "NEXT_PERIOD"
      : "NOW";

  function edit(update: () => void) {
    update();
    setPreviewed(null);
    setErrorMessage(null);
  }

  async function loadPreview(params: ChangeParams) {
    try {
      setPreviewed({ params, data: await getPreview(params).unwrap() });
    } catch (error) {
      setPreviewed(null);
      setErrorMessage(
        getErrorMessage(error, t("Unable to preview the consequences.")),
      );
    }
  }

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!/^\d+$/.test(quantity.trim()) || Number(quantity) < 1) {
      setErrorMessage(t("The quantity must be a whole number, 1 or more."));
      return;
    }

    await loadPreview({
      id,
      when,
      quantity: Number(quantity),
      ...(plan ? { planId: plan.id } : {}),
    });
  }

  async function handleConfirm({ params, data }: Previewed) {
    setErrorMessage(null);

    try {
      await change({ ...params, confirmation: data.confirmation }).unwrap();
      onSaved(
        params.when === "NOW"
          ? t("Subscription changed.")
          : t("Change scheduled for the next period."),
      );
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Unable to save this change.")));

      // Shows the consequences as they are now, to be confirmed again.
      if (isConflict(error)) {
        await loadPreview(params);
      }
    }
  }

  return (
    <form className="space-y-5" onSubmit={handlePreview}>
      <p className="text-sm leading-6 text-slate-600">
        {t("Today: {plan}, {price}.", {
          plan: subscription.plan.name,
          price: formatSubscriptionPricing(subscription, i18n),
        })}
      </p>
      <PlanSelect
        disabled={isSaving}
        id="change-plan"
        isActiveOnly
        label={t("New plan")}
        onChange={(next) => edit(() => setPlan(next))}
        placeholder={t("Keep the plan and its agreed price")}
        productId={subscription.plan.product.id}
        value={plan}
      />
      <FormField
        disabled={isSaving}
        inputMode="numeric"
        label={t("Quantity *")}
        onChange={(next) => edit(() => setQuantity(next))}
        required
        value={quantity}
      />
      {isTrialOrUpcoming ? null : (
        <SelectField<ChangeParams["when"]>
          disabled={isSaving}
          hint={
            canStartNow
              ? undefined
              : t(
                  "This plan has another billing interval: it can only start at the next period.",
                )
          }
          label={t("When")}
          onChange={(next) => edit(() => setWhen(next))}
          options={[
            ...(canWait
              ? [
                  {
                    label: t("At the next period, on {date}", {
                      date: formatDate(subscription.currentPeriodEnd),
                    }),
                    value: "NEXT_PERIOD" as const,
                  },
                ]
              : []),
            ...(canStartNow
              ? [
                  {
                    label: t("Now, for the days that are left"),
                    value: "NOW" as const,
                  },
                ]
              : []),
          ]}
          value={when}
        />
      )}

      <FormError message={errorMessage} />
      {previewed ? (
        <>
          <Consequences preview={previewed.data} />
          <button
            className="rounded-xl bg-amber-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isSaving || isFetching}
            onClick={() => handleConfirm(previewed)}
            type="button"
          >
            {isSaving ? t("Saving...") : t("Confirm the change")}
          </button>
        </>
      ) : (
        <button
          className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isFetching}
          type="submit"
        >
          {isFetching ? t("Loading...") : t("Preview consequences")}
        </button>
      )}
    </form>
  );
}

function Consequences({ preview }: { preview: ChangePreview }) {
  const i18n = useI18n();
  const { formatDate, formatMoney, t } = i18n;
  const { after, before, currency, invoice, nextPeriod, proration } = preview;
  const money = (amount: number) => formatMoney(amount, currency);
  const describe = (terms: ChangePreview["before"]) =>
    `${terms.quantity > 1 ? `${terms.quantity} × ` : ""}${terms.planName} · ${money(terms.amount)} / ${formatInterval(terms.interval, terms.intervalCount, i18n)}`;
  const toRefund = preview.creditNotes.reduce(
    (sum, creditNote) => sum + creditNote.toRefund,
    0,
  );

  return (
    <div
      aria-label={t("Consequences")}
      className="space-y-3 rounded-[1.25rem] border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-slate-700"
      role="group"
    >
      <Consequence title={t("Price excl. VAT, discount included")}>
        {describe(before)} → <strong>{describe(after)}</strong>
      </Consequence>
      {proration ? (
        <Consequence title={t("Days that are left")}>
          {t("{remaining} of {total}, from {date}: {amount} excl. VAT", {
            remaining: proration.remainingDays,
            total: proration.totalDays,
            date: formatDate(proration.effectiveAt),
            amount: money(proration.amount),
          })}
        </Consequence>
      ) : null}
      {invoice ? (
        <Consequence title={t("Issued on confirmation")}>
          {t(
            "An invoice of {amount}, due {count} day later.|An invoice of {amount}, due {count} days later.",
            { amount: money(invoice.amount), count: invoice.paymentTermsDays },
          )}
        </Consequence>
      ) : null}
      {preview.creditNotes.length > 0 ? (
        <Consequence title={t("Issued on confirmation")}>
          <ul className="list-disc pl-5">
            {preview.creditNotes.map((creditNote) => (
              <li key={creditNote.invoiceId}>
                {t("A credit note of {amount} on", {
                  amount: money(creditNote.amount),
                })}{" "}
                <Link
                  className="font-medium text-slate-950 underline"
                  href={`/invoices/${creditNote.invoiceId}`}
                >
                  {creditNote.invoiceNumber}
                </Link>
              </li>
            ))}
          </ul>
        </Consequence>
      ) : null}
      {toRefund > 0 ? (
        <Consequence title={t("To give back to the customer")}>
          {t(
            "{amount}, already paid. The invoice will ask you to record the refund.",
            { amount: money(toRefund) },
          )}
        </Consequence>
      ) : null}
      {preview.notCredited > 0 ? (
        <Consequence title={t("Not credited")}>
          {t(
            "{amount} excl. VAT: the invoices of the period were already credited.",
            { amount: money(preview.notCredited) },
          )}
        </Consequence>
      ) : null}
      {preview.nothingBilled ? (
        <Consequence title={t("Nothing is billed now")}>
          {t(nothingBilledTexts[preview.nothingBilled])}
        </Consequence>
      ) : null}
      {nextPeriod ? (
        <Consequence title={t("Next period")}>
          {t("From {date}: {amount} for each period, VAT included.", {
            date: formatDate(nextPeriod.startsAt),
            amount: money(nextPeriod.amount),
          })}
        </Consequence>
      ) : null}
      {preview.replacedChangeId ? (
        <Consequence title={t("Scheduled change")}>
          {t("The change that was waiting is forgotten.")}
        </Consequence>
      ) : null}
    </div>
  );
}

const nothingBilledTexts: Record<
  NonNullable<ChangePreview["nothingBilled"]>,
  MessageKey
> = {
  TRIAL: "The free trial goes on until its end.",
  NOT_STARTED: "The subscription has not started.",
  NO_INVOICE: "The invoice of the current period was canceled.",
};

function Consequence({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <div>
      <p className="font-semibold text-slate-950">{title}</p>
      <div>{children}</div>
    </div>
  );
}
