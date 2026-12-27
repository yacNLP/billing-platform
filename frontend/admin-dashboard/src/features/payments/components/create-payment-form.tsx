"use client";

import { useState } from "react";

import {
  FormError,
  FormField,
  SelectField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { InvoiceSelect } from "@/features/invoices/components/invoice-select";
import { Total } from "@/features/invoices/components/invoice-lines";
import { getBalance } from "@/features/invoices/remaining-amount";
import type { Invoice } from "@/features/invoices/types";
import { useCreatePaymentMutation } from "@/features/payments/payments-api";
import type { PaymentStatus } from "@/features/payments/types";
import { formatDate } from "@/lib/formatters";
import { formatMoney, toAmountInput, toMinorUnits } from "@/lib/money";

const getToday = () => new Date().toISOString().slice(0, 10);

type CreatePaymentFormProps = {
  /** Shown without a choice when it is given. */
  initialInvoice?: Invoice;
  onCreated: () => void;
};

export function CreatePaymentForm({
  initialInvoice,
  onCreated,
}: CreatePaymentFormProps) {
  const [invoice, setInvoice] = useState<Invoice | null>(
    initialInvoice ?? null,
  );
  const [amount, setAmount] = useState(() => getAmountInput(invoice));
  const [status, setStatus] = useState<PaymentStatus>("SUCCESS");
  const [paidAt, setPaidAt] = useState(getToday);
  const [failureReason, setFailureReason] = useState("");
  const [provider, setProvider] = useState("");
  const [providerReference, setProviderReference] = useState("");
  const [createPayment, { isLoading }] = useCreatePaymentMutation();
  const paid = invoice ? toMinorUnits(amount, invoice.currency) : null;
  const remainingAfter =
    invoice && paid !== null ? getBalance(invoice) - paid : null;
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    if (!invoice) {
      throw new Error("Please select an invoice.");
    }

    if (paid === null || remainingAfter === null) {
      throw new Error("Please enter a valid amount.");
    }

    await createPayment({
      invoiceId: invoice.id,
      amount: paid,
      currency: invoice.currency,
      status,
      ...(status === "SUCCESS"
        ? { paidAt: `${paidAt}T00:00:00.000Z`, remainingAfter }
        : { failureReason: failureReason.trim() }),
      provider: provider.trim() || undefined,
      providerReference: providerReference.trim() || undefined,
    }).unwrap();

    return "";
  }, onCreated);

  function handleInvoiceChange(nextInvoice: Invoice | null) {
    setInvoice(nextInvoice);
    setAmount(getAmountInput(nextInvoice));
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {initialInvoice ? null : (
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
      )}

      {invoice ? (
        <section className="rounded-[1.25rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
          <h3 className="text-lg font-semibold text-slate-950">
            {invoice.invoiceNumber}
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            {invoice.customer.name} · due {formatDate(invoice.dueAt)}
          </p>
          <dl className="mt-4 space-y-2 text-sm">
            <Total
              label="Total of the invoice"
              value={formatMoney(invoice.amountDue, invoice.currency)}
            />
            {invoice.amountCredited > 0 ? (
              <Total
                label="Credited"
                value={formatMoney(invoice.amountCredited, invoice.currency)}
              />
            ) : null}
            <Total
              label="Already paid"
              value={formatMoney(invoice.amountPaid, invoice.currency)}
            />
            <Total
              isStrong
              label="Still due"
              value={formatMoney(getBalance(invoice), invoice.currency)}
            />
          </dl>
        </section>
      ) : null}

      <SelectField
        disabled={isLoading}
        label="Status *"
        onChange={setStatus}
        options={[
          { label: "Received", value: "SUCCESS" },
          { label: "Failed", value: "FAILED" },
        ]}
        value={status}
      />
      <FormField
        disabled={isLoading || !invoice}
        hint={invoice ? `In ${invoice.currency}.` : undefined}
        inputMode="decimal"
        label="Amount *"
        onChange={setAmount}
        required
        value={amount}
      />
      {invoice &&
      status === "SUCCESS" &&
      remainingAfter !== null &&
      remainingAfter !== 0 ? (
        <p
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900"
          role="status"
        >
          {remainingAfter > 0
            ? `Partial payment: ${formatMoney(remainingAfter, invoice.currency)} will still be due.`
            : `More than what is due: ${formatMoney(-remainingAfter, invoice.currency)} will be to give back to the customer.`}
        </p>
      ) : null}

      {status === "SUCCESS" ? (
        <FormField
          disabled={isLoading}
          label="Paid at *"
          max={getToday()}
          onChange={setPaidAt}
          required
          type="date"
          value={paidAt}
        />
      ) : (
        <FormField
          disabled={isLoading}
          label="Failure reason *"
          maxLength={1000}
          onChange={setFailureReason}
          required
          value={failureReason}
        />
      )}
      <FormField
        disabled={isLoading}
        label="Provider"
        maxLength={100}
        onChange={setProvider}
        placeholder="Bank transfer, card, cheque..."
        value={provider}
      />
      <FormField
        disabled={isLoading}
        label="Provider reference"
        maxLength={200}
        onChange={setProviderReference}
        value={providerReference}
      />

      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>
        {initialInvoice ? "Record payment" : "Create payment"}
      </SubmitButton>
    </form>
  );
}

function getAmountInput(invoice: Invoice | null): string {
  return invoice ? toAmountInput(getBalance(invoice), invoice.currency) : "";
}
