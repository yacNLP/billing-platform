"use client";

import { useState } from "react";

import { FormError, SubmitButton } from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { DiscountFields } from "@/features/subscriptions/components/discount-fields";
import {
  type DiscountDraft,
  formatDiscount,
  toDiscount,
} from "@/features/subscriptions/discounts";
import {
  useEndDiscountMutation,
  useSetDiscountMutation,
} from "@/features/subscriptions/subscriptions-api";
import type { Subscription } from "@/features/subscriptions/types";
import { useI18n } from "@/i18n/i18n";

type DiscountFormProps = {
  onSaved: (message: string) => void;
  subscription: Subscription;
};

export function DiscountForm({ onSaved, subscription }: DiscountFormProps) {
  const i18n = useI18n();
  const { formatDate, getErrorMessage, t } = i18n;
  const { currencySnapshot: currency, id } = subscription;
  const [draft, setDraft] = useState<DiscountDraft>({
    kind: "RATE",
    value: "",
    periods: "",
  });
  const [endError, setEndError] = useState<string | null>(null);
  const [setDiscount, { isLoading: isSaving }] = useSetDiscountMutation();
  const [endDiscount, { isLoading: isEnding }] = useEndDiscountMutation();
  const isLoading = isSaving || isEnding;
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    const discount = toDiscount(draft, currency);

    if (!discount) {
      throw new Error(
        t(
          "Enter a percentage between 0 and 100 or an amount, and at most 120 periods.",
        ),
      );
    }

    await setDiscount({ id, ...discount }).unwrap();
    return t("Discount saved.");
  }, onSaved);
  // The one that goes on after the current period.
  const current = subscription.discounts.find(
    ({ endsAt }) => !endsAt || endsAt > subscription.currentPeriodEnd,
  );

  async function handleEnd() {
    setEndError(null);

    try {
      await endDiscount(id).unwrap();
      onSaved(t("Discount ended."));
    } catch (error) {
      setEndError(getErrorMessage(error, t("Unable to save. Try again.")));
    }
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-600">
        {t(
          "It counts from the next invoice, on {date}. The invoices already issued do not change: credit them to correct them.",
          {
            date: formatDate(
              subscription.isUpcoming && !subscription.trialEnd
                ? subscription.currentPeriodStart
                : subscription.currentPeriodEnd,
            ),
          },
        )}
      </p>
      {current ? (
        <div className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm text-slate-700">
          <p>
            {t("Discount in force: {discount}. A new one replaces it.", {
              discount: formatDiscount(current, currency, i18n),
            })}
          </p>
          <button
            className="rounded-xl border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isLoading}
            onClick={handleEnd}
            type="button"
          >
            {t("End it from the next invoice")}
          </button>
        </div>
      ) : null}
      <DiscountFields
        currency={currency}
        disabled={isLoading}
        isRequired
        onChange={setDraft}
        value={draft}
      />
      <FormError message={errorMessage ?? endError} />
      <SubmitButton isLoading={isLoading}>
        {t("Save the discount")}
      </SubmitButton>
    </form>
  );
}
