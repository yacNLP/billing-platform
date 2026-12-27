"use client";

import { FormEvent, useState } from "react";

import { MissingDetailsNotice } from "@/features/invoices/components/missing-details-notice";
import { useI18n } from "@/i18n/i18n";
import { CustomerSelect } from "@/features/customers/components/customer-select";
import type { CustomerSummary } from "@/features/customers/types";
import { PlanSelect } from "@/features/plans/components/plan-select";
import { formatPricing } from "@/features/plans/pricing";
import type { Plan } from "@/features/plans/types";
import { ProductSelect } from "@/features/products/components/product-select";
import type { Product } from "@/features/products/types";
import { FormField } from "@/components/admin/form-field";
import { DiscountFields } from "@/features/subscriptions/components/discount-fields";
import { NO_DISCOUNT, toDiscount } from "@/features/subscriptions/discounts";
import { ReplacementNotice } from "@/features/subscriptions/components/replacement-notice";
import {
  useCreateSubscriptionMutation,
  useGetReplacementPreviewQuery,
} from "@/features/subscriptions/subscriptions-api";

function toIsoDateString(dateValue: string): string | undefined {
  if (!dateValue) {
    return undefined;
  }

  return new Date(`${dateValue}T00:00:00.000Z`).toISOString();
}

type CreateSubscriptionFormProps = {
  isEmbedded?: boolean;
  onCreated?: () => void;
};

export function CreateSubscriptionForm({
  isEmbedded = false,
  onCreated,
}: CreateSubscriptionFormProps) {
  const i18n = useI18n();
  const { formatDate, getErrorMessage, t } = i18n;
  const [customer, setCustomer] = useState<CustomerSummary | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [discount, setDiscount] = useState(NO_DISCOUNT);
  const [startDate, setStartDate] = useState("");
  const [cancelAtPeriodEnd, setCancelAtPeriodEnd] = useState(false);
  // The confirmation that was accepted: any change has to be accepted again.
  const [confirmedReplacement, setConfirmedReplacement] = useState<
    string | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createSubscription, { isLoading, isSuccess }] =
    useCreateSubscriptionMutation();
  const {
    currentData: replacement,
    error: replacementError,
    isFetching: isLoadingReplacement,
    refetch: refetchReplacement,
  } = useGetReplacementPreviewQuery(
    { customerId: customer?.id ?? 0, productId: product?.id ?? 0 },
    { skip: !customer || !product, refetchOnMountOrArgChange: true },
  );
  const replacementConfirmation = replacement?.confirmation ?? null;
  const needsConfirmation =
    replacementConfirmation !== null &&
    replacementConfirmation !== confirmedReplacement;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!customer) {
      setErrorMessage(t("Please select a customer."));
      return;
    }

    if (!plan) {
      setErrorMessage(t("Please select a plan."));
      return;
    }

    if (!/^\d+$/.test(quantity.trim()) || Number(quantity) < 1) {
      setErrorMessage(t("The quantity must be a whole number, 1 or more."));
      return;
    }

    const newDiscount =
      discount.kind === "NONE"
        ? undefined
        : toDiscount(discount, plan.currency);

    if (newDiscount === null) {
      setErrorMessage(
        t(
          "Enter a percentage between 0 and 100 or an amount, and at most 120 periods.",
        ),
      );
      return;
    }

    if (needsConfirmation) {
      setErrorMessage(t("Please confirm the replacement first."));
      return;
    }

    try {
      await createSubscription({
        customerId: customer.id,
        planId: plan.id,
        quantity: Number(quantity),
        discount: newDiscount,
        startDate: toIsoDateString(startDate),
        cancelAtPeriodEnd,
        ...(replacementConfirmation ? { replacementConfirmation } : {}),
      }).unwrap();

      setCustomer(null);
      setProduct(null);
      setPlan(null);
      setQuantity("1");
      setDiscount(NO_DISCOUNT);
      setStartDate("");
      setCancelAtPeriodEnd(false);
      onCreated?.();
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, t("Unable to create subscription.")),
      );
      void refetchReplacement();
    }
  }

  const formContent = (
    <>
      {!isEmbedded ? (
        <div className="space-y-2">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
            {t("Create subscription")}
          </h2>
          <p className="text-sm text-slate-600">
            {t(
              "Choose the customer, product, and plan before confirming the subscription. The first invoice is issued now, or after the free trial if the plan has one.",
            )}
          </p>
        </div>
      ) : null}

      <form
        className={isEmbedded ? "space-y-4" : "mt-6 space-y-4"}
        onSubmit={handleSubmit}
      >
        <MissingDetailsNotice customer={customer} />
        <CustomerSelect
          disabled={isLoading}
          id="subscription-customer"
          label={t("Customer *")}
          onChange={setCustomer}
          placeholder={t("Search by name or email")}
          required
          value={customer}
        />

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <ProductSelect
            disabled={isLoading}
            id="subscription-product"
            label={t("Product *")}
            onChange={(nextProduct) => {
              setProduct(nextProduct);
              setPlan(null);
            }}
            placeholder={t("Search a product")}
            required
            value={product}
          />

          <PlanSelect
            disabled={isLoading || !product}
            id="subscription-plan"
            isActiveOnly
            // Another product has other plans: starts from a new search.
            key={product?.id}
            label={t("Plan *")}
            onChange={setPlan}
            placeholder={
              product ? t("Search an active plan") : t("Select a product first")
            }
            productId={product?.id}
            required
            value={plan}
          />
        </div>

        <FormField
          disabled={isLoading}
          inputMode="numeric"
          label={t("Quantity *")}
          onChange={setQuantity}
          required
          value={quantity}
        />
        <DiscountFields
          currency={plan?.currency ?? null}
          disabled={isLoading}
          onChange={setDiscount}
          value={discount}
        />

        <div className="space-y-2">
          <label
            className="text-sm font-medium text-slate-700"
            htmlFor="subscription-start-date"
          >
            {t("Start date")}
          </label>
          <input
            className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
            disabled={isLoading}
            id="subscription-start-date"
            name="startDate"
            onChange={(event) => setStartDate(event.target.value)}
            type="date"
            value={startDate}
          />
        </div>

        <label className="flex items-center gap-3 text-sm font-medium text-slate-700">
          <input
            checked={cancelAtPeriodEnd}
            className="h-4 w-4 rounded border border-[var(--color-border)]"
            disabled={isLoading}
            onChange={(event) => setCancelAtPeriodEnd(event.target.checked)}
            type="checkbox"
          />
          {t("Do not renew after first period")}
        </label>

        {customer && product && plan ? (
          <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <div className="space-y-2">
              <p className="text-sm font-medium uppercase tracking-[0.2em] text-[var(--color-accent)]">
                {t("Summary")}
              </p>
              <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                {t("{customer} will subscribe to {product}", {
                  customer: customer.name,
                  product: product.name,
                })}
              </h3>
              <p className="text-sm leading-6 text-slate-600">
                {t("Plan: {name} · {price}", {
                  name: plan.name,
                  price: `${Number(quantity) > 1 ? `${quantity} × ` : ""}${formatPricing(plan, i18n)}`,
                })}
              </p>
            </div>

            <dl className="mt-4 grid grid-cols-1 gap-3 text-sm text-slate-600 md:grid-cols-3">
              <div>
                <dt className="font-medium text-slate-600">
                  {t("Start date")}
                </dt>
                <dd>
                  {startDate
                    ? formatDate(`${startDate}T00:00:00.000Z`)
                    : t("Today if left empty")}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-600">
                  {t("First invoice")}
                </dt>
                <dd>
                  {plan.trialDays > 0
                    ? t("After the {trialDays}-day free trial", {
                        trialDays: plan.trialDays,
                      })
                    : startDate > new Date().toISOString().slice(0, 10)
                      ? t("On the start date")
                      : t("Generated automatically")}
                </dd>
              </div>
              <div>
                <dt className="font-medium text-slate-600">
                  {t("Renewal behavior")}
                </dt>
                <dd>
                  {cancelAtPeriodEnd
                    ? t("Cancel at current period end")
                    : t("Renew normally")}
                </dd>
              </div>
            </dl>
          </section>
        ) : null}

        {replacement && replacement.subscriptions.length > 0 ? (
          <ReplacementNotice
            isConfirmed={!needsConfirmation}
            onConfirmedChange={(isConfirmed) =>
              setConfirmedReplacement(
                isConfirmed ? replacementConfirmation : null,
              )
            }
            preview={replacement}
          />
        ) : null}

        {replacementError ? (
          <p className="text-sm text-red-600" role="alert">
            {t("Unable to check the existing subscriptions of this customer.")}
          </p>
        ) : null}

        {errorMessage ? (
          <p className="text-sm text-red-600" role="alert">
            {errorMessage}
          </p>
        ) : null}

        {isSuccess ? (
          <p className="text-sm text-emerald-600" role="status">
            {t("Subscription created.")}
          </p>
        ) : null}

        <button
          className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isLoading || isLoadingReplacement}
          type="submit"
        >
          {isLoading ? t("Creating...") : t("Create subscription")}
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
