"use client";

import { FormEvent, useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { ProductSelect } from "@/features/products/components/product-select";
import type { Product } from "@/features/products/types";
import { useGetTenantSettingsQuery } from "@/features/tenant-settings/tenant-settings-api";
import { useCreatePlanMutation } from "@/features/plans/plans-api";
import type { BillingInterval } from "@/features/plans/types";
import { toMinorUnits } from "@/lib/money";

const intervalOptions: BillingInterval[] = ["DAY", "WEEK", "MONTH", "YEAR"];

/** Capitals, digits, "-" and "_" only, which is what the API accepts. */
function toPlanCode(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "_")
    .slice(0, 64);
}

type CreatePlanFormProps = {
  isEmbedded?: boolean;
  onCreated?: () => void;
};

export function CreatePlanForm({
  isEmbedded = false,
  onCreated,
}: CreatePlanFormProps) {
  const { getErrorMessage, locale, t } = useI18n();
  // Follows the name until somebody writes another one.
  const [ownCode, setCode] = useState<string | null>(null);
  const [name, setName] = useState("");
  const code = ownCode ?? toPlanCode(name.trim());
  const [description, setDescription] = useState("");
  const [product, setProduct] = useState<Product | null>(null);
  const [price, setPrice] = useState("");
  const [interval, setInterval] = useState<BillingInterval>("MONTH");
  const [intervalCount, setIntervalCount] = useState("1");
  const [trialDays, setTrialDays] = useState("0");
  const [active, setActive] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createPlan, { isLoading, isSuccess }] = useCreatePlanMutation();
  // A company bills in one currency, chosen in its settings.
  const { data: settings, isError: isSettingsError } =
    useGetTenantSettingsQuery();
  const currency = settings?.defaultCurrency ?? "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const parsedIntervalCount = Number(intervalCount);
    const parsedTrialDays = Number(trialDays);
    const amountInMinorUnits = toMinorUnits(price, currency);

    if (!product) {
      setErrorMessage(t("Please select a product."));
      return;
    }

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
      await createPlan({
        code,
        name: name.trim(),
        description: description.trim() || undefined,
        productId: product.id,
        amount: amountInMinorUnits,
        currency,
        interval,
        intervalCount: parsedIntervalCount,
        trialDays: parsedTrialDays,
        active,
      }).unwrap();

      setCode(null);
      setName("");
      setDescription("");
      setProduct(null);
      setPrice("");
      setInterval("MONTH");
      setIntervalCount("1");
      setTrialDays("0");
      setActive(true);
      onCreated?.();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Unable to create plan.")));
    }
  }

  const formContent = (
    <>
      {!isEmbedded ? (
        <div className="space-y-2">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
            {t("Create plan")}
          </h2>
          <p className="text-sm text-slate-600">
            {t("Add a billing plan and attach it to an active product.")}
          </p>
        </div>
      ) : null}

      <form
        className={isEmbedded ? "space-y-4" : "mt-6 space-y-4"}
        onSubmit={handleSubmit}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="plan-name"
            >
              {t("Name *")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="plan-name"
              name="name"
              onChange={(event) => setName(event.target.value)}
              required
              type="text"
              value={name}
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="plan-code"
            >
              {t("Code *")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] px-4 py-3 text-sm uppercase text-slate-950 outline-none transition focus:border-slate-400"
              id="plan-code"
              name="code"
              onChange={(event) => setCode(toPlanCode(event.target.value))}
              required
              type="text"
              value={code}
            />
          </div>
        </div>

        <div className="space-y-2">
          <label
            className="text-sm font-medium text-slate-700"
            htmlFor="plan-description"
          >
            {t("Description")}
          </label>
          <textarea
            className="min-h-28 w-full rounded-xl border border-[var(--color-border)] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
            id="plan-description"
            name="description"
            onChange={(event) => setDescription(event.target.value)}
            value={description}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ProductSelect
            disabled={isLoading}
            id="plan-product"
            label={t("Product *")}
            onChange={setProduct}
            placeholder={t("Search an active product")}
            required
            value={product}
          />

          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="plan-price"
            >
              {t("Price *")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="plan-price"
              inputMode="decimal"
              name="price"
              onChange={(event) => setPrice(event.target.value)}
              placeholder={locale === "fr" ? "29,99" : "29.99"}
              required
              type="text"
              value={price}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="plan-currency"
            >
              {t("Currency *")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] px-4 py-3 text-sm uppercase text-slate-950 outline-none transition focus:border-slate-400"
              disabled
              id="plan-currency"
              type="text"
              value={currency}
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="plan-interval"
            >
              {t("Interval *")}
            </label>
            <select
              className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="plan-interval"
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
              htmlFor="plan-interval-count"
            >
              {t("Interval count *")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="plan-interval-count"
              min={1}
              name="intervalCount"
              onChange={(event) => setIntervalCount(event.target.value)}
              required
              type="number"
              value={intervalCount}
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="plan-trial-days"
            >
              {t("Trial days *")}
            </label>
            <input
              className="w-full rounded-xl border border-[var(--color-border)] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
              id="plan-trial-days"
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

        {isSettingsError ? (
          <p className="text-sm text-red-600" role="alert">
            {t("Unable to load the currency of the workspace.")}
          </p>
        ) : null}

        {errorMessage ? (
          <p className="text-sm text-red-600" role="alert">
            {errorMessage}
          </p>
        ) : null}

        {isSuccess ? (
          <p className="text-sm text-emerald-600" role="status">
            {t("Plan created.")}
          </p>
        ) : null}

        <button
          className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isLoading || !currency}
          type="submit"
        >
          {isLoading ? t("Creating...") : t("Create plan")}
        </button>
      </form>
    </>
  );

  if (isEmbedded) {
    return formContent;
  }

  return (
    <section className="pb-8 pt-2">
      <div className="mx-auto w-full max-w-5xl rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-6 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        {formContent}
      </div>
    </section>
  );
}
