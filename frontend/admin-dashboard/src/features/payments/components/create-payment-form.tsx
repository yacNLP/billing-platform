"use client";

import { FormEvent, useState } from "react";

import { InvoiceSelect } from "@/features/invoices/components/invoice-select";
import type { Invoice } from "@/features/invoices/types";
import { useCreatePaymentMutation } from "@/features/payments/payments-api";
import type { PaymentStatus } from "@/features/payments/types";
import { getErrorMessage } from "@/lib/api-error";
import { formatDate } from "@/lib/formatters";
import { formatMoney, toAmountInput } from "@/lib/money";

function toIsoDateString(dateValue: string): string | undefined {
  if (!dateValue) {
    return undefined;
  }

  return new Date(`${dateValue}T00:00:00.000Z`).toISOString();
}

function getTodayInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}

type CreatePaymentFormProps = {
  isEmbedded?: boolean;
  onCreated?: () => void;
};

export function CreatePaymentForm({
  isEmbedded = false,
  onCreated,
}: CreatePaymentFormProps) {
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [status, setStatus] = useState<PaymentStatus>("SUCCESS");
  const [paidAt, setPaidAt] = useState("");
  const [failureReason, setFailureReason] = useState("");
  const [provider, setProvider] = useState("");
  const [providerReference, setProviderReference] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createPayment, { isLoading, isSuccess }] = useCreatePaymentMutation();
  function handleInvoiceChange(nextInvoice: Invoice | null) {
    setInvoice(nextInvoice);
    setPaidAt(
      nextInvoice && status === "SUCCESS" ? getTodayInputValue() : "",
    );
  }

  function handleStatusChange(nextStatus: PaymentStatus) {
    setStatus(nextStatus);

    if (nextStatus === "SUCCESS") {
      setFailureReason("");
      setPaidAt((currentValue) => currentValue || getTodayInputValue());
      return;
    }

    setPaidAt("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const paidAtIso = toIsoDateString(paidAt);
    const normalizedFailureReason = failureReason.trim();
    const normalizedProvider = provider.trim();
    const normalizedProviderReference = providerReference.trim();

    if (!invoice) {
      setErrorMessage("Please select an invoice.");
      return;
    }

    if (status === "SUCCESS" && !paidAtIso) {
      setErrorMessage("Paid at is required for successful payments.");
      return;
    }

    if (status === "FAILED" && !normalizedFailureReason) {
      setErrorMessage("Failure reason is required for failed payments.");
      return;
    }

    try {
      await createPayment({
        invoiceId: invoice.id,
        amount: invoice.amountDue,
        currency: invoice.currency,
        status,
        paidAt: status === "SUCCESS" ? paidAtIso : undefined,
        failureReason:
          status === "FAILED" ? normalizedFailureReason : undefined,
        provider: normalizedProvider || undefined,
        providerReference: normalizedProviderReference || undefined,
      }).unwrap();

      setInvoice(null);
      setStatus("SUCCESS");
      setPaidAt("");
      setFailureReason("");
      setProvider("");
      setProviderReference("");
      onCreated?.();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, "Unable to create payment."));
    }
  }

  const formContent = (
    <>
      {!isEmbedded ? (
        <div className="space-y-2">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
            Create payment
          </h2>
          <p className="text-sm text-slate-600">
            Select an open invoice, review the payment details, and record the
            payment outcome.
          </p>
        </div>
      ) : null}

      <form className={isEmbedded ? "space-y-4" : "mt-6 space-y-4"} onSubmit={handleSubmit}>
          <InvoiceSelect
            disabled={isLoading}
            id="payment-invoice"
            label="Invoice *"
            onChange={handleInvoiceChange}
            placeholder="Search by number or customer"
            required
            status="ISSUED,OVERDUE"
            value={invoice}
          />

          {invoice ? (
            <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
              <div className="space-y-2">
                <p className="text-sm font-medium uppercase tracking-[0.2em] text-[var(--color-accent)]">
                  Summary
                </p>
                <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                  Payment for {invoice.invoiceNumber}
                </h3>
                <p className="text-sm leading-6 text-slate-600">
                  {invoice.customer.name} · {invoice.customer.email}
                </p>
              </div>

              <dl className="mt-4 grid gap-3 text-sm text-slate-600 md:grid-cols-4">
                <div>
                  <dt className="font-medium text-slate-500">Invoice status</dt>
                  <dd>{invoice.status}</dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">Amount due</dt>
                  <dd>
                    {formatMoney(invoice.amountDue, invoice.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">Amount paid</dt>
                  <dd>
                    {formatMoney(invoice.amountPaid, invoice.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">Payment amount</dt>
                  <dd>
                    {formatMoney(invoice.amountDue, invoice.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-slate-500">Due date</dt>
                  <dd>{formatDate(invoice.dueAt)}</dd>
                </div>
              </dl>
            </section>
          ) : null}

          <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <div className="space-y-2">
              <h3 className="text-lg font-semibold tracking-tight text-slate-950">
                Payment details
              </h3>
              <p className="text-sm leading-6 text-slate-600">
                Payment amount and currency must match the selected invoice.
              </p>
            </div>

            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="payment-amount"
                >
                  Amount *
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                  disabled
                  id="payment-amount"
                  inputMode="decimal"
                  placeholder="49.00"
                  required
                  type="text"
                  value={
                    invoice
                      ? toAmountInput(invoice.amountDue, invoice.currency)
                      : ""
                  }
                />
              </div>

              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="payment-currency"
                >
                  Currency *
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm uppercase text-slate-950 outline-none transition focus:border-slate-400"
                  disabled
                  id="payment-currency"
                  maxLength={3}
                  required
                  type="text"
                  value={invoice?.currency ?? ""}
                />
              </div>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="payment-status"
                >
                  Status *
                </label>
                <select
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                  disabled={isLoading}
                  id="payment-status"
                  onChange={(event) =>
                    handleStatusChange(event.target.value as PaymentStatus)
                  }
                  value={status}
                >
                  <option value="SUCCESS">SUCCESS</option>
                  <option value="FAILED">FAILED</option>
                </select>
              </div>

              {status === "SUCCESS" ? (
                <div className="space-y-2">
                  <label
                    className="text-sm font-medium text-slate-700"
                    htmlFor="payment-paid-at"
                  >
                    Paid at *
                  </label>
                  <input
                    className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                    disabled={isLoading}
                    id="payment-paid-at"
                    max={getTodayInputValue()}
                    onChange={(event) => setPaidAt(event.target.value)}
                    required
                    type="date"
                    value={paidAt}
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <label
                    className="text-sm font-medium text-slate-700"
                    htmlFor="payment-failure-reason"
                  >
                    Failure reason *
                  </label>
                  <input
                    className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                    disabled={isLoading}
                    id="payment-failure-reason"
                    maxLength={1000}
                    onChange={(event) => setFailureReason(event.target.value)}
                    required
                    type="text"
                    value={failureReason}
                  />
                </div>
              )}
            </div>
          </section>

          <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
            <div className="space-y-2">
              <h3 className="text-lg font-semibold tracking-tight text-slate-950">
                Provider details
              </h3>
              <p className="text-sm leading-6 text-slate-600">
                Optional metadata for manual reconciliation or external payment
                provider references.
              </p>
            </div>

            <div className="mt-5 grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="payment-provider"
                >
                  Provider
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                  disabled={isLoading}
                  id="payment-provider"
                  maxLength={100}
                  onChange={(event) => setProvider(event.target.value)}
                  placeholder="Bank transfer, card, cheque..."
                  type="text"
                  value={provider}
                />
              </div>

              <div className="space-y-2">
                <label
                  className="text-sm font-medium text-slate-700"
                  htmlFor="payment-provider-reference"
                >
                  Provider reference
                </label>
                <input
                  className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400"
                  disabled={isLoading}
                  id="payment-provider-reference"
                  maxLength={200}
                  onChange={(event) => setProviderReference(event.target.value)}
                  type="text"
                  value={providerReference}
                />
              </div>
            </div>
          </section>

          {errorMessage ? (
            <p className="text-sm text-red-600" role="alert">
              {errorMessage}
            </p>
          ) : null}

          {isSuccess ? (
            <p className="text-sm text-emerald-600" role="status">
              Payment created.
            </p>
          ) : null}

          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isLoading}
            type="submit"
          >
            {isLoading ? "Creating..." : "Create payment"}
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
