"use client";

import { FormEvent, useState } from "react";

import { CustomerSelect } from "@/features/customers/components/customer-select";
import type { CustomerSummary } from "@/features/customers/types";
import { PlanSelect } from "@/features/plans/components/plan-select";
import { formatPricing } from "@/features/plans/pricing";
import type { Plan } from "@/features/plans/types";
import { ProductSelect } from "@/features/products/components/product-select";
import type { Product } from "@/features/products/types";
import { ReplacementNotice } from "@/features/subscriptions/components/replacement-notice";
import {
  useCreateSubscriptionMutation,
  useGetReplacementPreviewQuery,
} from "@/features/subscriptions/subscriptions-api";
import { getErrorMessage } from "@/lib/api-error";
import { formatDate } from "@/lib/formatters";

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
  const [customer, setCustomer] = useState<CustomerSummary | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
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
      setErrorMessage("Please select a customer.");
      return;
    }

    if (!plan) {
      setErrorMessage("Please select a plan.");
      return;
    }

    if (needsConfirmation) {
      setErrorMessage("Please confirm the replacement first.");
      return;
    }

    try {
      await createSubscription({
        customerId: customer.id,
        planId: plan.id,
        startDate: toIsoDateString(startDate),
        cancelAtPeriodEnd,
        ...(replacementConfirmation ? { replacementConfirmation } : {}),
      }).unwrap();

      setCustomer(null);
      setProduct(null);
      setPlan(null);
      setStartDate("");
      setCancelAtPeriodEnd(false);
      onCreated?.();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, "Unable to create subscription."));
      void refetchReplacement();
    }
  }

  const formContent = (
    <>
      {!isEmbedded ? (
        <div className="space-y-2">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
            Create subscription
          </h2>
          <p className="text-sm text-slate-600">
            Choose the customer, product, and plan before confirming the
            subscription. The first invoice is issued now, or after the free
            trial if the plan has one.
          </p>
        </div>
      ) : null}

      <form className={isEmbedded ? "space-y-4" : "mt-6 space-y-4"} onSubmit={handleSubmit}>
          <CustomerSelect
            disabled={isLoading}
            id="subscription-customer"
            label="Customer *"
            onChange={setCustomer}
            placeholder="Search by name or email"
            required
            value={customer}
          />

          <div className="grid gap-4 md:grid-cols-2">
            <ProductSelect
              disabled={isLoading}
              id="subscription-product"
              label="Product *"
              onChange={(nextProduct) => {
                setProduct(nextProduct);
                setPlan(null);
              }}
              placeholder="Search a product"
              required
              value={product}
            />

            <PlanSelect
              disabled={isLoading || !product}
              id="subscription-plan"
              isActiveOnly
              // Another product has other plans: starts from a new search.
              key={product?.id}
              label="Plan *"
              onChange={setPlan}
              placeholder={
                product ? "Search an active plan" : "Select a product first"
              }
              productId={product?.id}
              required
              value={plan}
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium text-slate-700"
              htmlFor="subscription-start-date"
            >
              Start date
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
            Do not renew after first period
          </label>

          {customer && product && plan ? (
            <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
              <div className="space-y-2">
                <p className="text-sm font-medium uppercase tracking-[0.2em] text-[var(--color-accent)]">
                  Summary
                </p>
                <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                  {customer.name} will subscribe to {product.name}
                </h3>
                <p className="text-sm leading-6 text-slate-600">
                  Plan: {plan.name} · {formatPricing(plan)}
                </p>
              </div>

              <dl className="mt-4 grid gap-3 text-sm text-slate-600 md:grid-cols-3">
                <div>
                  <dt className="font-medium text-slate-500">Start date</dt>
                  <dd>
                    {startDate
                      ? formatDate(`${startDate}T00:00:00.000Z`)
                      : "Today if left empty"}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">First invoice</dt>
                  <dd>
                    {plan.trialDays > 0
                      ? `After the ${plan.trialDays}-day free trial`
                      : startDate > new Date().toISOString().slice(0, 10)
                        ? "On the start date"
                        : "Generated automatically"}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">
                    Renewal behavior
                  </dt>
                  <dd>
                    {cancelAtPeriodEnd
                      ? "Cancel at current period end"
                      : "Renew normally"}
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
              Unable to check the existing subscriptions of this customer.
            </p>
          ) : null}

          {errorMessage ? (
            <p className="text-sm text-red-600" role="alert">
              {errorMessage}
            </p>
          ) : null}

          {isSuccess ? (
            <p className="text-sm text-emerald-600" role="status">
              Subscription created.
            </p>
          ) : null}

          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isLoading || isLoadingReplacement}
            type="submit"
          >
            {isLoading ? "Creating..." : "Create subscription"}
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
