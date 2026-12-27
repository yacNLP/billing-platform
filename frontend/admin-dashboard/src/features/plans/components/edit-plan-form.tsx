"use client";

import { FormEvent, useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { useUpdatePlanMutation } from "@/features/plans/plans-api";
import type { BillingInterval, Plan } from "@/features/plans/types";
import { toAmountInput, toMinorUnits } from "@/lib/money";

const intervalOptions: BillingInterval[] = ["DAY", "WEEK", "MONTH", "YEAR"];

type EditPlanFormProps = {
  plan: Plan;
  isEmbedded?: boolean;
  onUpdated?: () => void;
};

export function EditPlanForm({
  plan,
  isEmbedded = false,
  onUpdated,
}: EditPlanFormProps) {
  const { getErrorMessage, t } = useI18n();
  const [code, setCode] = useState(plan.code);
  const [name, setName] = useState(plan.name);
  const [description, setDescription] = useState(plan.description || "");
  const [price, setPrice] = useState(toAmountInput(plan.amount, plan.currency));
  const [interval, setInterval] = useState<BillingInterval>(plan.interval);
  const [intervalCount, setIntervalCount] = useState(
    String(plan.intervalCount),
  );
  const [trialDays, setTrialDays] = useState(String(plan.trialDays));
  const [active, setActive] = useState(plan.active);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [updatePlan, { isLoading }] = useUpdatePlanMutation();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const parsedIntervalCount = Number(intervalCount);
    const parsedTrialDays = Number(trialDays);
    const amountInMinorUnits = toMinorUnits(price, plan.currency);

    if (!Number.isInteger(parsedIntervalCount) || parsedIntervalCount < 1) {
      setErrorMessage(t("Interval count must be at least 1."));
      return;
    }

    if (!Number.isInteger(parsedTrialDays) || parsedTrialDays < 0) {
      setErrorMessage(t("Trial days must be 0 or more."));
      return;
    }

    if (amountInMinorUnits === null) {
      setErrorMessage(t("Please enter a valid price."));
      return;
    }

    try {
      await updatePlan({
        id: plan.id,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        description: description.trim() || undefined,
        amount: amountInMinorUnits,
        interval,
        intervalCount: parsedIntervalCount,
        trialDays: parsedTrialDays,
        active,
      }).unwrap();

      setSuccessMessage(t("Plan updated."));
      onUpdated?.();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Unable to update plan.")));
    }
  }

  const formContent = (
    <>
      <div className="space-y-2">
        {!isEmbedded ? (
          <h3 className="text-2xl font-semibold tracking-tight text-slate-950">
            {t("Edit plan")}
          </h3>
        ) : null}
        <p className="text-sm text-slate-600">
          {t(
            "Update the current plan pricing, billing interval, and metadata.",
          )}
        </p>
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
          {t(
            "Changes apply to the plan catalog. Existing subscriptions keep their original price and billing interval.",
          )}
        </p>
      </div>

      <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="edit-plan-code"
            >
              {t("Code")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm uppercase text-slate-950 outline-none transition focus:border-slate-400"
              id="edit-plan-code"
              name="code"
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              required
              type="text"
              value={code}
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="edit-plan-name"
            >
              {t("Name")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="edit-plan-name"
              name="name"
              onChange={(event) => setName(event.target.value)}
              required
              type="text"
              value={name}
            />
          </div>
        </div>

        <div className="space-y-2">
          <label
            className="text-sm font-medium text-slate-700"
            htmlFor="edit-plan-description"
          >
            {t("Description")}
          </label>
          <textarea
            className="min-h-28 w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
            id="edit-plan-description"
            name="description"
            onChange={(event) => setDescription(event.target.value)}
            value={description}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="edit-plan-price"
            >
              {t("Price")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="edit-plan-price"
              inputMode="decimal"
              name="price"
              onChange={(event) => setPrice(event.target.value)}
              required
              type="text"
              value={price}
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="edit-plan-currency"
            >
              {t("Currency")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm uppercase text-slate-950 outline-none transition focus:border-slate-400"
              disabled
              id="edit-plan-currency"
              type="text"
              value={plan.currency}
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="edit-plan-interval"
            >
              {t("Interval")}
            </label>
            <select
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="edit-plan-interval"
              name="interval"
              onChange={(event) =>
                setInterval(event.target.value as BillingInterval)
              }
              value={interval}
            >
              {intervalOptions.map((option) => (
                <option key={option} value={option}>
                  {t(option)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="edit-plan-interval-count"
            >
              {t("Interval count")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="edit-plan-interval-count"
              min={1}
              name="intervalCount"
              onChange={(event) => setIntervalCount(event.target.value)}
              required
              type="number"
              value={intervalCount}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="edit-plan-trial-days"
            >
              {t("Trial days")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="edit-plan-trial-days"
              min={0}
              name="trialDays"
              onChange={(event) => setTrialDays(event.target.value)}
              required
              type="number"
              value={trialDays}
            />
          </div>
        </div>

        <label className="flex items-center gap-3 text-sm font-medium text-slate-700">
          <input
            checked={active}
            className="h-4 w-4 rounded border border-[var(--color-border)]"
            onChange={(event) => setActive(event.target.checked)}
            type="checkbox"
          />
          {t("Active plan")}
        </label>

        {errorMessage ? (
          <p className="text-sm text-red-600" role="alert">
            {errorMessage}
          </p>
        ) : null}

        {successMessage ? (
          <p className="text-sm text-emerald-600" role="status">
            {successMessage}
          </p>
        ) : null}

        <button
          className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isLoading}
          type="submit"
        >
          {isLoading ? t("Saving...") : t("Save changes")}
        </button>
      </form>
    </>
  );

  if (isEmbedded) {
    return formContent;
  }

  return (
    <section className="mt-8 rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      {formContent}
    </section>
  );
}
