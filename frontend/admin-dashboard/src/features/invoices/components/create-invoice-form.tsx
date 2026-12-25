"use client";

import { FormEvent, useMemo, useState } from "react";

import { useGetCustomersQuery } from "@/features/customers/customers-api";
import { useCreateInvoiceMutation } from "@/features/invoices/invoices-api";
import { useGetPlansQuery } from "@/features/plans/plans-api";
import { useGetSubscriptionsQuery } from "@/features/subscriptions/subscriptions-api";
import { isInTrial } from "@/features/subscriptions/trial";
import { formatDate, formatMoney } from "@/lib/formatters";

function toMinorUnits(amountInput: string): number | null {
  const normalized = amountInput.trim().replace(",", ".");

  if (!normalized) {
    return null;
  }

  const parsed = Number(normalized);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return Math.round(parsed * 100);
}

function toIsoDateString(dateValue: string): string | undefined {
  if (!dateValue) {
    return undefined;
  }

  return new Date(`${dateValue}T00:00:00.000Z`).toISOString();
}

function toDateInputValue(value: string | Date): string {
  return new Date(value).toISOString().slice(0, 10);
}

function getTodayInputValue(): string {
  return toDateInputValue(new Date());
}

function getDefaultDueDateInputValue(): string {
  const dueDate = new Date();
  dueDate.setUTCDate(dueDate.getUTCDate() + 7);

  return toDateInputValue(dueDate);
}

type CreateInvoiceFormProps = {
  isEmbedded?: boolean;
  onCreated?: () => void;
};

export function CreateInvoiceForm({
  isEmbedded = false,
  onCreated,
}: CreateInvoiceFormProps) {
  const [customerId, setCustomerId] = useState("");
  const [subscriptionId, setSubscriptionId] = useState("");
  const [amountDue, setAmountDue] = useState("");
  const [currency, setCurrency] = useState("EUR");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [issuedAt, setIssuedAt] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createInvoice, { isLoading, isSuccess }] = useCreateInvoiceMutation();
  const {
    data: customers,
    isLoading: isLoadingCustomers,
    error: customersError,
  } = useGetCustomersQuery({ page: 1, pageSize: 100 });
  const {
    data: subscriptions,
    isLoading: isLoadingSubscriptions,
    error: subscriptionsError,
  } = useGetSubscriptionsQuery({ page: 1, pageSize: 100 });
  const {
    data: plans,
    isLoading: isLoadingPlans,
    error: plansError,
  } = useGetPlansQuery({ page: 1, pageSize: 100 });

  const billedSubscriptions = useMemo(
    () =>
      (subscriptions?.data || []).filter(
        // A past due subscription keeps its service, so it is still billed.
        ({ status }) => status === "ACTIVE" || status === "PAST_DUE",
      ),
    [subscriptions],
  );
  const selectedSubscription = useMemo(
    () =>
      billedSubscriptions.find(
        (subscription) => subscription.id === Number(subscriptionId),
      ),
    [billedSubscriptions, subscriptionId],
  );
  const selectedCustomer = useMemo(
    () => customers?.data.find((customer) => customer.id === Number(customerId)),
    [customerId, customers],
  );
  const selectedPlan = useMemo(
    () => plans?.data.find((plan) => plan.id === selectedSubscription?.planId),
    [plans, selectedSubscription],
  );
  const amountInMinorUnits = useMemo(() => toMinorUnits(amountDue), [amountDue]);
  const hasManualAmountAdjustment =
    selectedSubscription !== undefined &&
    amountInMinorUnits !== null &&
    amountInMinorUnits !== selectedSubscription.amountSnapshot;
  const hasManualPeriodAdjustment =
    selectedSubscription !== undefined &&
    periodStart !== "" &&
    periodEnd !== "" &&
    (periodStart !== toDateInputValue(selectedSubscription.currentPeriodStart) ||
      periodEnd !== toDateInputValue(selectedSubscription.currentPeriodEnd));

  function handleSubscriptionChange(nextSubscriptionId: string) {
    setSubscriptionId(nextSubscriptionId);

    const subscription = billedSubscriptions.find(
      (item) => item.id === Number(nextSubscriptionId),
    );

    if (!subscription) {
      setCustomerId("");
      setAmountDue("");
      setCurrency("EUR");
      setPeriodStart("");
      setPeriodEnd("");
      setIssuedAt("");
      setDueAt("");
      return;
    }

    setCustomerId(String(subscription.customerId));
    setAmountDue((subscription.amountSnapshot / 100).toFixed(2));
    setCurrency(subscription.currencySnapshot);
    // A free trial cannot be billed: only what follows it can.
    setPeriodStart(
      toDateInputValue(
        isInTrial(subscription)
          ? subscription.trialEnd
          : subscription.currentPeriodStart,
      ),
    );
    setPeriodEnd(
      isInTrial(subscription)
        ? ""
        : toDateInputValue(subscription.currentPeriodEnd),
    );
    setIssuedAt(getTodayInputValue());
    setDueAt(getDefaultDueDateInputValue());
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const parsedCustomerId = Number(customerId);
    const parsedSubscriptionId = Number(subscriptionId);
    const amountInMinorUnits = toMinorUnits(amountDue);
    const periodStartIso = toIsoDateString(periodStart);
    const periodEndIso = toIsoDateString(periodEnd);
    const issuedAtIso = toIsoDateString(issuedAt);
    const dueAtIso = toIsoDateString(dueAt);
    const normalizedCurrency = currency.trim().toUpperCase();

    if (!Number.isInteger(parsedCustomerId) || parsedCustomerId <= 0) {
      setErrorMessage("Please select a customer.");
      return;
    }

    if (!Number.isInteger(parsedSubscriptionId) || parsedSubscriptionId <= 0) {
      setErrorMessage("Please select a subscription.");
      return;
    }

    if (amountInMinorUnits === null) {
      setErrorMessage("Please enter a valid amount.");
      return;
    }

    if (!periodStartIso || !periodEndIso || !dueAtIso) {
      setErrorMessage("Please fill the required invoice dates.");
      return;
    }

    if (new Date(periodEndIso).getTime() <= new Date(periodStartIso).getTime()) {
      setErrorMessage("Period end must be after period start.");
      return;
    }

    if (
      issuedAtIso &&
      new Date(dueAtIso).getTime() < new Date(issuedAtIso).getTime()
    ) {
      setErrorMessage("Due date must be on or after issued date.");
      return;
    }

    try {
      await createInvoice({
        subscriptionId: parsedSubscriptionId,
        customerId: parsedCustomerId,
        amountDue: amountInMinorUnits,
        currency: normalizedCurrency || undefined,
        periodStart: periodStartIso,
        periodEnd: periodEndIso,
        issuedAt: issuedAtIso,
        dueAt: dueAtIso,
      }).unwrap();

      setCustomerId("");
      setSubscriptionId("");
      setAmountDue("");
      setCurrency("EUR");
      setPeriodStart("");
      setPeriodEnd("");
      setIssuedAt("");
      setDueAt("");
      onCreated?.();
    } catch {
      setErrorMessage("Unable to create invoice.");
    }
  }

  const formContent = (
    <>
      {!isEmbedded ? (
        <div className="space-y-2">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
            Create invoice
          </h2>
          <p className="text-sm text-slate-600">
            Select a subscription and review the prefilled invoice details
            before creating a manual invoice.
          </p>
        </div>
      ) : null}

      <form className={isEmbedded ? "space-y-4" : "mt-6 space-y-4"} onSubmit={handleSubmit}>
          <div className="grid gap-4">
            <div className="space-y-2">
              <label
                className="text-sm font-medium text-slate-700"
                htmlFor="invoice-subscription"
              >
                Subscription *
              </label>
              <select
                className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                disabled={isLoading || isLoadingSubscriptions || isLoadingPlans}
                id="invoice-subscription"
                onChange={(event) => handleSubscriptionChange(event.target.value)}
                required
                value={subscriptionId}
              >
                <option value="">
                  {isLoadingSubscriptions
                    ? "Loading subscriptions..."
                    : "Select a subscription"}
                </option>
                {billedSubscriptions.map((subscription) => {
                  const customer = customers?.data.find(
                    (item) => item.id === subscription.customerId,
                  );
                  const plan = plans?.data.find(
                    (item) => item.id === subscription.planId,
                  );

                  return (
                    <option key={subscription.id} value={subscription.id}>
                      Subscription #{subscription.id} ·{" "}
                      {customer?.name ?? `Customer ${subscription.customerId}`} ·{" "}
                      {plan
                        ? `${plan.name} / ${plan.code}`
                        : `Plan ${subscription.planId}`}{" "}
                      ·{" "}
                      {formatMoney(
                        subscription.amountSnapshot,
                        subscription.currencySnapshot,
                      )}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {selectedSubscription && selectedCustomer ? (
            <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
              <div className="space-y-2">
                <p className="text-sm font-medium uppercase tracking-[0.2em] text-[var(--color-accent)]">
                  Summary
                </p>
                <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                  Invoice for {selectedCustomer.name}
                </h3>
                <p className="text-sm leading-6 text-slate-600">
                  Plan:{" "}
                  {selectedPlan
                    ? `${selectedPlan.name} / ${selectedPlan.code}`
                    : `Plan ${selectedSubscription.planId}`}
                </p>
              </div>

              <dl className="mt-4 grid gap-3 text-sm text-slate-600 md:grid-cols-4">
                <div>
                  <dt className="font-medium text-slate-500">Period</dt>
                  <dd>
                    {periodStart && periodEnd
                      ? `${formatDate(`${periodStart}T00:00:00.000Z`)} - ${formatDate(
                          `${periodEnd}T00:00:00.000Z`,
                        )}`
                      : "Select a subscription"}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">Amount</dt>
                  <dd>
                    {amountDue && currency
                      ? `${amountDue} ${currency}`
                      : "Missing amount"}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">Due date</dt>
                  <dd>
                    {dueAt
                      ? formatDate(`${dueAt}T00:00:00.000Z`)
                      : "Select a due date"}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">Customer email</dt>
                  <dd>{selectedCustomer.email}</dd>
                </div>
              </dl>
            </section>
          ) : null}

          <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <div className="space-y-2">
              <h3 className="text-lg font-semibold tracking-tight text-slate-950">
                Advanced invoice details
              </h3>
              <p className="text-sm leading-6 text-slate-600">
                Use these fields only for manual invoice adjustments.
              </p>
            </div>

            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="invoice-amount"
                >
                  Amount due *
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                  disabled={isLoading}
                  id="invoice-amount"
                  inputMode="decimal"
                  onChange={(event) => setAmountDue(event.target.value)}
                  placeholder="49.00"
                  required
                  type="text"
                  value={amountDue}
                />
              </div>

              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="invoice-currency"
                >
                  Currency
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm uppercase text-slate-950 outline-none transition focus:border-slate-400"
                  disabled={isLoading}
                  id="invoice-currency"
                  maxLength={3}
                  onChange={(event) =>
                    setCurrency(event.target.value.toUpperCase())
                  }
                  type="text"
                  value={currency}
                />
              </div>
            </div>

            {hasManualAmountAdjustment ? (
              <p className="mt-4 rounded-[1.25rem] border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                This amount differs from the selected subscription price (
                {formatMoney(
                  selectedSubscription.amountSnapshot,
                  selectedSubscription.currencySnapshot,
                )}
                ). Keep this only for a manual invoice adjustment.
              </p>
            ) : null}

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="invoice-period-start"
                >
                  Period start *
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                  disabled={isLoading}
                  id="invoice-period-start"
                  onChange={(event) => setPeriodStart(event.target.value)}
                  required
                  type="date"
                  value={periodStart}
                />
              </div>

              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="invoice-period-end"
                >
                  Period end *
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                  disabled={isLoading}
                  id="invoice-period-end"
                  onChange={(event) => setPeriodEnd(event.target.value)}
                  required
                  type="date"
                  value={periodEnd}
                />
              </div>
            </div>

            {selectedSubscription && isInTrial(selectedSubscription) ? (
              <p className="mt-4 rounded-[1.25rem] border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                This subscription is in a free trial until{" "}
                {formatDate(selectedSubscription.trialEnd)}. The trial cannot be
                billed, and the first paid period is invoiced automatically.
              </p>
            ) : null}

            {hasManualPeriodAdjustment ? (
              <p className="mt-4 rounded-[1.25rem] border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                This period differs from the subscription period. Use only for a
                manual adjustment; overlapping invoices will be rejected.
              </p>
            ) : null}

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="invoice-issued-at"
                >
                  Issued at
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                  disabled={isLoading}
                  id="invoice-issued-at"
                  onChange={(event) => setIssuedAt(event.target.value)}
                  type="date"
                  value={issuedAt}
                />
              </div>

              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="invoice-due-at"
                >
                  Due at *
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                  disabled={isLoading}
                  id="invoice-due-at"
                  onChange={(event) => setDueAt(event.target.value)}
                  required
                  type="date"
                  value={dueAt}
                />
              </div>
            </div>
          </section>

          {customersError || subscriptionsError || plansError ? (
            <p className="text-sm text-red-600" role="alert">
              Unable to load customers, subscriptions, or plans.
            </p>
          ) : null}

          {errorMessage ? (
            <p className="text-sm text-red-600" role="alert">
              {errorMessage}
            </p>
          ) : null}

          {isSuccess ? (
            <p className="text-sm text-emerald-600" role="status">
              Invoice created.
            </p>
          ) : null}

          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={
              isLoading ||
              isLoadingCustomers ||
              isLoadingSubscriptions ||
              isLoadingPlans
            }
            type="submit"
          >
            {isLoading ? "Creating..." : "Create invoice"}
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
