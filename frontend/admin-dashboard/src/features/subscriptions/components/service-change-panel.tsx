"use client";

import Link from "next/link";
import type { FormEvent, ReactNode } from "react";
import { useState } from "react";

import { useToast } from "@/components/admin/toast-provider";
import { formatDebts } from "@/features/subscriptions/debts";
import {
  useLazyGetResumptionPreviewQuery,
  useLazyGetSuspensionPreviewQuery,
  useResumeSubscriptionMutation,
  useSuspendSubscriptionMutation,
} from "@/features/subscriptions/subscriptions-api";
import type {
  BillingPeriod,
  InvoiceSummary,
  ResumptionPreview,
  SuspensionPreview,
} from "@/features/subscriptions/types";
import { getErrorMessage, isConflict } from "@/lib/api-error";
import { formatDate, formatDateTime,  } from "@/lib/formatters";
import { formatMoney } from "@/lib/money";

type ServiceChange = "suspend" | "resume";

type Preview =
  | { change: "suspend"; data: SuspensionPreview }
  | { change: "resume"; data: ResumptionPreview };

const texts = {
  suspend: {
    title: "Confirm a suspension",
    description:
      "RevenueOps does not cut the service. Enter when it was really suspended: no period that starts after this date will be billed.",
    dateLabel: "Service suspended on",
    confirm: "Confirm suspension",
    done: "Suspension recorded.",
  },
  resume: {
    title: "Confirm a resumption",
    description:
      "RevenueOps does not restore the service. Enter when it was really resumed: billing starts again from this date.",
    dateLabel: "Service resumed on",
    confirm: "Confirm resumption",
    done: "Resumption recorded.",
  },
};

/** The value of a datetime-local input, in the time zone of the browser. */
function toInputValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

type ServiceChangePanelProps = {
  change: ServiceChange;
  subscriptionId: number;
  onClose: () => void;
};

export function ServiceChangePanel({
  change,
  subscriptionId,
  onClose,
}: ServiceChangePanelProps) {
  const text = texts[change];
  const { showToast } = useToast();
  const [effectiveAt, setEffectiveAt] = useState(() =>
    toInputValue(new Date()),
  );
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [getSuspensionPreview, suspensionPreview] =
    useLazyGetSuspensionPreviewQuery();
  const [getResumptionPreview, resumptionPreview] =
    useLazyGetResumptionPreviewQuery();
  const [suspend, { isLoading: isSuspending }] =
    useSuspendSubscriptionMutation();
  const [resume, { isLoading: isResuming }] = useResumeSubscriptionMutation();
  const isPreviewing =
    suspensionPreview.isFetching || resumptionPreview.isFetching;
  const isSaving = isSuspending || isResuming;
  const isBlocked =
    preview?.change === "resume" &&
    preview.data.pendingRegularizations.length > 0;

  async function loadPreview(date: string) {
    const params = { id: subscriptionId, effectiveAt: date };

    try {
      setPreview(
        change === "suspend"
          ? { change, data: await getSuspensionPreview(params).unwrap() }
          : { change, data: await getResumptionPreview(params).unwrap() },
      );
    } catch (error) {
      setPreview(null);
      setErrorMessage(
        getErrorMessage(error, "Unable to preview the consequences."),
      );
    }
  }

  async function handlePreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    await loadPreview(new Date(effectiveAt).toISOString());
  }

  async function handleConfirm() {
    if (!preview) {
      return;
    }

    setErrorMessage(null);
    const body = {
      id: subscriptionId,
      // The date that was previewed, whatever the field contains now.
      effectiveAt: preview.data.effectiveAt,
      confirmation: preview.data.confirmation,
      ...(note.trim() ? { note: note.trim() } : {}),
    };

    try {
      await (change === "suspend" ? suspend(body) : resume(body)).unwrap();
      showToast(text.done);
      onClose();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, "Unable to save this change."));

      // Shows the consequences as they are now, to be confirmed again.
      if (isConflict(error)) {
        await loadPreview(preview.data.effectiveAt);
      }
    }
  }

  return (
    <section className="rounded-[1.5rem] border border-amber-200 bg-amber-50 p-4 sm:p-6">
      <h3 className="text-xl font-semibold tracking-tight text-amber-950">
        {text.title}
      </h3>
      <p className="mt-2 text-sm leading-6 text-amber-900">
        {text.description}
      </p>

      <form className="mt-4 space-y-3" onSubmit={handlePreview}>
        <label className="block space-y-1.5 text-sm font-medium text-amber-950">
          <span>{text.dateLabel}</span>
          <input
            className="w-full rounded-xl border border-amber-200 bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-amber-400"
            disabled={isSaving}
            onChange={(event) => {
              setEffectiveAt(event.target.value);
              setPreview(null);
            }}
            required
            type="datetime-local"
            value={effectiveAt}
          />
        </label>
        {preview ? null : (
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              className="rounded-xl bg-amber-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isPreviewing}
              type="submit"
            >
              {isPreviewing ? "Loading..." : "Preview consequences"}
            </button>
            <CloseButton onClick={onClose} />
          </div>
        )}
      </form>

      {errorMessage ? (
        <p className="mt-4 text-sm text-red-700" role="alert">
          {errorMessage}
        </p>
      ) : null}

      {preview ? (
        <div className="mt-4 space-y-4">
          <div
            aria-label="Consequences"
            className="space-y-3 rounded-[1.25rem] border border-amber-200 bg-white p-4 text-sm leading-6 text-slate-700"
            role="group"
          >
            {preview.change === "suspend" ? (
              <SuspensionConsequences preview={preview.data} />
            ) : (
              <ResumptionConsequences preview={preview.data} />
            )}
          </div>

          <label className="block space-y-1.5 text-sm font-medium text-amber-950">
            <span>Note, kept in the history</span>
            <textarea
              className="w-full rounded-xl border border-amber-200 bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-amber-400"
              disabled={isSaving}
              maxLength={1000}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              value={note}
            />
          </label>

          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              className="rounded-xl bg-amber-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isSaving || isPreviewing || isBlocked}
              onClick={handleConfirm}
              type="button"
            >
              {isSaving ? "Saving..." : text.confirm}
            </button>
            <CloseButton disabled={isSaving} onClick={onClose} />
          </div>
        </div>
      ) : null}
    </section>
  );
}

function SuspensionConsequences({ preview }: { preview: SuspensionPreview }) {
  const { amount, currency, invoicesKept, invoicesToReview, periodsToBill } =
    preview;

  return (
    <>
      <Consequence title={`Suspended from ${formatDateTime(preview.effectiveAt)}`}>
        No later period is billed until a resumption is confirmed.
      </Consequence>
      <Consequence title="Remaining due">
        {formatDebts(preview.outstanding)}. It stays payable.
      </Consequence>
      {periodsToBill.length > 0 ? (
        <Consequence title="Issued on confirmation">
          These periods started before the suspension and are not billed yet.
          Each invoice is due {preview.paymentTermsDays} day(s) after its issue:
          <PeriodList amount={amount} currency={currency} periods={periodsToBill} />
        </Consequence>
      ) : null}
      {invoicesKept.length > 0 ? (
        <Consequence title="Kept, due in full">
          These periods started before the suspension. There is no proration:
          <InvoiceList invoices={invoicesKept} />
        </Consequence>
      ) : null}
      {invoicesToReview.length > 0 ? (
        <Consequence title="To regularize">
          These invoices start after the suspension. None is changed
          automatically: you will have to decide on each one.
          <InvoiceList invoices={invoicesToReview} />
        </Consequence>
      ) : null}
    </>
  );
}

function ResumptionConsequences({ preview }: { preview: ResumptionPreview }) {
  const { currentPeriod, laterPeriods, pendingRegularizations } = preview;
  const periodEnd = formatDate(currentPeriod.periodEnd);

  return (
    <>
      <Consequence title="Remaining due">
        {formatDebts(preview.outstanding)}.{" "}
        {preview.resultingStatus === "PAST_DUE"
          ? "The subscription comes back as past due until the overdue amount is paid."
          : "The subscription comes back as active."}
      </Consequence>
      {preview.periodToBill ? (
        <Consequence title="New billing cycle">
          An invoice of {formatMoney(preview.amount, preview.currency)} is issued
          on confirmation, from {formatDate(currentPeriod.periodStart)} to{" "}
          {periodEnd}. It is due {preview.paymentTermsDays} day(s) later.
        </Consequence>
      ) : (
        <Consequence title="Current billing cycle kept">
          The days until {periodEnd} are already covered. Nothing is billed
          before that date.
        </Consequence>
      )}
      {laterPeriods > 0 ? (
        <Consequence title="Later periods">
          {laterPeriods} later period{laterPeriods > 1 ? "s have" : " has"}{" "}
          already started. The renewal job bills{" "}
          {laterPeriods > 1 ? "them, after a dry run and your confirmation" : "it"}
          .
        </Consequence>
      ) : null}
      {pendingRegularizations.length > 0 ? (
        <Consequence title="Decide on these invoices first">
          They were issued for periods that start in the suspension:
          <InvoiceList invoices={pendingRegularizations} />
        </Consequence>
      ) : null}
    </>
  );
}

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

function PeriodList({
  amount,
  currency,
  periods,
}: {
  amount: number;
  currency: string;
  periods: BillingPeriod[];
}) {
  return (
    <ul className="list-disc pl-5">
      {periods.map(({ periodEnd, periodStart }) => (
        <li key={periodStart}>
          {formatDate(periodStart)} → {formatDate(periodEnd)} ·{" "}
          {formatMoney(amount, currency)}
        </li>
      ))}
    </ul>
  );
}

function InvoiceList({ invoices }: { invoices: InvoiceSummary[] }) {
  return (
    <ul className="list-disc pl-5">
      {invoices.map((invoice) => (
        <li key={invoice.id}>
          <Link
            className="font-medium text-slate-950 underline"
            href={`/invoices/${invoice.id}`}
          >
            {invoice.invoiceNumber}
          </Link>{" "}
          · {invoice.status} · {formatDate(invoice.periodStart)} →{" "}
          {formatDate(invoice.periodEnd)} ·{" "}
          {formatMoney(invoice.amountDue, invoice.currency)}
        </li>
      ))}
    </ul>
  );
}

function CloseButton({
  disabled = false,
  onClick,
}: {
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      Back
    </button>
  );
}
