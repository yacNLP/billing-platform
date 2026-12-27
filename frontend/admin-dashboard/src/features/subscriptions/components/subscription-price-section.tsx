"use client";

import Link from "next/link";
import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import { formatInterval } from "@/features/plans/pricing";
import { ChangeForm } from "@/features/subscriptions/components/change-form";
import { DiscountForm } from "@/features/subscriptions/components/discount-form";
import { formatDiscount } from "@/features/subscriptions/discounts";
import {
  useCancelWaitingChangeMutation,
  useGetSubscriptionChangesQuery,
} from "@/features/subscriptions/subscriptions-api";
import type {
  PeriodPrice,
  Subscription,
  SubscriptionChange,
} from "@/features/subscriptions/types";
import { useI18n } from "@/i18n/i18n";
import { useAppSelector } from "@/store/hooks";

/** What the subscription costs, now and next, and how it changes. */
export function SubscriptionPriceSection({
  subscription,
}: {
  subscription: Subscription;
}) {
  const i18n = useI18n();
  const { formatDate, formatMoney, getErrorMessage, t } = i18n;
  const { showToast } = useToast();
  const canMutate = useAppSelector(selectCanMutateBilling);
  const [drawer, setDrawer] = useState<"change" | "discount" | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cancelWaiting, { isLoading }] = useCancelWaitingChangeMutation();
  const { data: changes = [] } = useGetSubscriptionChangesQuery(
    subscription.id,
  );
  const { currencySnapshot: currency, nextPrice, price } = subscription;
  const [waiting] = subscription.changes;
  const canChange =
    canMutate &&
    !subscription.isReplaced &&
    (subscription.status === "ACTIVE" || subscription.status === "PAST_DUE");
  const describePrice = ({
    amount,
    discountAmount,
    quantity,
    unitAmount,
  }: PeriodPrice) =>
    [
      formatMoney(amount, currency),
      quantity > 1 || discountAmount > 0
        ? `(${quantity} × ${formatMoney(unitAmount, currency)}${
            discountAmount > 0
              ? ` − ${formatMoney(discountAmount, currency)}`
              : ""
          })`
        : "",
    ]
      .join(" ")
      .trim();

  function handleSaved(message: string) {
    setDrawer(null);
    showToast(message);
  }

  async function handleCancelWaiting() {
    setErrorMessage(null);

    try {
      await cancelWaiting(subscription.id).unwrap();
      showToast(t("Scheduled change forgotten."));
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Unable to save. Try again.")));
    }
  }

  return (
    <section
      aria-labelledby="subscription-price"
      className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6"
    >
      <h3
        className="text-xl font-semibold tracking-tight text-slate-950"
        id="subscription-price"
      >
        {t("Price and quantity")}
      </h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        {t("For each period, without VAT.")}
      </p>

      <dl className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white text-sm">
        <Item
          label={
            subscription.trialEnd &&
            subscription.currentPeriodEnd <= subscription.trialEnd
              ? t("After the trial")
              : t("Current period")
          }
          value={describePrice(price)}
        />
        {nextPrice ? (
          <Item
            label={t("Next period, from {date}", {
              date: formatDate(subscription.currentPeriodEnd),
            })}
            value={describePrice(nextPrice)}
          />
        ) : null}
        {subscription.discounts.map((discount) => (
          <Item
            key={discount.id}
            label={
              discount.startsAt > subscription.currentPeriodStart
                ? t("Discount from {date}", {
                    date: formatDate(discount.startsAt),
                  })
                : t("Discount")
            }
            value={formatDiscount(discount, currency, i18n)}
          />
        ))}
      </dl>

      {waiting ? (
        <div className="mt-4 space-y-3 rounded-[1.25rem] border border-sky-200 bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-900">
          <p>
            {t("On {date}, this subscription becomes {terms}.", {
              date: formatDate(subscription.currentPeriodEnd),
              terms: `${waiting.quantity} × ${waiting.plan.name}, ${formatMoney(waiting.amount, currency)} / ${formatInterval(waiting.interval, waiting.intervalCount, i18n)}`,
            })}
          </p>
          {canMutate ? (
            <button
              className="rounded-xl border border-sky-300 bg-white px-3 py-2 font-medium text-sky-900 transition hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isLoading}
              onClick={handleCancelWaiting}
              type="button"
            >
              {t("Forget this change")}
            </button>
          ) : null}
        </div>
      ) : null}
      {errorMessage ? (
        <p className="mt-4 text-sm text-red-700" role="alert">
          {errorMessage}
        </p>
      ) : null}

      {canChange ? (
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
            onClick={() => setDrawer("change")}
            type="button"
          >
            {t("Change plan or quantity")}
          </button>
          {nextPrice || subscription.isUpcoming ? (
            <button
              className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-800 transition hover:bg-slate-50"
              onClick={() => setDrawer("discount")}
              type="button"
            >
              {t("Discount")}
            </button>
          ) : null}
        </div>
      ) : null}

      {changes.length > 0 ? (
        <ul
          aria-label={t("Changes of plan or quantity")}
          className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white"
        >
          {changes.map((change) => (
            <ChangeItem change={change} currency={currency} key={change.id} />
          ))}
        </ul>
      ) : null}

      <AdminDrawer
        isOpen={drawer === "change"}
        onClose={() => setDrawer(null)}
        title={t("Change plan or quantity")}
      >
        <ChangeForm onSaved={handleSaved} subscription={subscription} />
      </AdminDrawer>
      <AdminDrawer
        isOpen={drawer === "discount"}
        onClose={() => setDrawer(null)}
        title={t("Discount")}
      >
        <DiscountForm onSaved={handleSaved} subscription={subscription} />
      </AdminDrawer>
    </section>
  );
}

function ChangeItem({
  change,
  currency,
}: {
  change: SubscriptionChange;
  currency: string;
}) {
  const { formatDate, formatMoney, t } = useI18n();
  const terms = (name: string, quantity: number, amount: number) =>
    `${quantity} × ${name} (${formatMoney(amount, currency)})`;
  const documents = [
    ...change.invoices.map(({ amountDue, id, invoiceNumber }) => ({
      amount: amountDue,
      invoiceId: id,
      number: invoiceNumber,
    })),
    ...change.creditNotes.map(({ amount, creditNoteNumber, invoiceId }) => ({
      amount: -amount,
      invoiceId,
      number: creditNoteNumber,
    })),
  ];

  return (
    <li className="space-y-1 px-4 py-3 text-sm">
      <p className="font-semibold text-slate-950">
        {terms(change.fromPlan.name, change.fromQuantity, change.fromAmount)} →{" "}
        {terms(change.plan.name, change.quantity, change.amount)}
      </p>
      <p className="text-slate-600">
        {change.canceledAt
          ? t("Forgotten on {date}", { date: formatDate(change.canceledAt) })
          : change.effectiveAt
            ? t("Since {date}", { date: formatDate(change.effectiveAt) })
            : t("Waits for the next period")}
        {documents.map(({ amount, invoiceId, number }) => (
          <span key={number}>
            {" · "}
            <Link
              className="font-medium text-slate-950 underline"
              href={`/invoices/${invoiceId}`}
            >
              {number}
            </Link>{" "}
            {formatMoney(amount, currency)}
          </span>
        ))}
      </p>
    </li>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="font-medium text-slate-600">{label}</dt>
      <dd className="font-semibold text-slate-950 sm:text-right">{value}</dd>
    </div>
  );
}
