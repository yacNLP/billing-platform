"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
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
import { toAmountInput, toMinorUnits } from "@/lib/money";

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
  const { formatDate, formatMoney, t } = useI18n();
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
      throw new Error(t("Please select an invoice."));
    }

    if (paid === null || remainingAfter === null) {
      throw new Error(t("Please enter a valid amount."));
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
          label={t("Invoice *")}
          onChange={handleInvoiceChange}
          placeholder={t("Search by number or customer")}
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
            {t("{name} · due {dueAt}", {
              name: invoice.customer.name,
              dueAt: formatDate(invoice.dueAt),
            })}
          </p>
          <dl className="mt-4 space-y-2 text-sm">
            <Total
              label={t("Total of the invoice")}
              value={formatMoney(invoice.amountDue, invoice.currency)}
            />
            {invoice.amountCredited > 0 ? (
              <Total
                label={t("Credited")}
                value={formatMoney(invoice.amountCredited, invoice.currency)}
              />
            ) : null}
            <Total
              label={t("Already paid")}
              value={formatMoney(invoice.amountPaid, invoice.currency)}
            />
            <Total
              isStrong
              label={t("Still due")}
              value={formatMoney(getBalance(invoice), invoice.currency)}
            />
          </dl>
        </section>
      ) : null}

      <SelectField
        disabled={isLoading}
        label={t("Status *")}
        onChange={setStatus}
        options={[
          { label: t("Received"), value: "SUCCESS" },
          { label: t("Failed"), value: "FAILED" },
        ]}
        value={status}
      />
      <FormField
        disabled={isLoading || !invoice}
        hint={
          invoice
            ? t("In {currency}.", { currency: invoice.currency })
            : undefined
        }
        inputMode="decimal"
        label={t("Amount *")}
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
            ? t("Partial payment: {remainingAfter} will still be due.", {
                remainingAfter: formatMoney(remainingAfter, invoice.currency),
              })
            : t(
                "More than what is due: {amount} will be to give back to the customer.",
                { amount: formatMoney(-remainingAfter, invoice.currency) },
              )}
        </p>
      ) : null}

      {status === "SUCCESS" ? (
        <FormField
          disabled={isLoading}
          label={t("Paid at *")}
          max={getToday()}
          onChange={setPaidAt}
          required
          type="date"
          value={paidAt}
        />
      ) : (
        <FormField
          disabled={isLoading}
          label={t("Failure reason *")}
          maxLength={1000}
          onChange={setFailureReason}
          required
          value={failureReason}
        />
      )}
      <FormField
        disabled={isLoading}
        label={t("Payment method")}
        maxLength={100}
        onChange={setProvider}
        placeholder={t("Bank transfer, card, cheque...")}
        value={provider}
      />
      <FormField
        disabled={isLoading}
        label={t("Reference of the payment")}
        maxLength={200}
        onChange={setProviderReference}
        value={providerReference}
      />

      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>
        {initialInvoice ? t("Record payment") : t("Create payment")}
      </SubmitButton>
    </form>
  );
}

function getAmountInput(invoice: Invoice | null): string {
  return invoice ? toAmountInput(getBalance(invoice), invoice.currency) : "";
}
