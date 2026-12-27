"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  useCancelRefundMutation,
  useCreateRefundMutation,
} from "@/features/invoices/invoices-api";
import { getBalance } from "@/features/invoices/remaining-amount";
import type { InvoiceDetails } from "@/features/invoices/types";
import { useCancelPaymentMutation } from "@/features/payments/payments-api";
import { toAmountInput, toMinorUnits } from "@/lib/money";

type MoneyFormProps = {
  invoice: InvoiceDetails;
  onSaved: (message: string) => void;
};

const getToday = () => new Date().toISOString().slice(0, 10);

/** Records money already given back: nothing is transferred from here. */
export function RefundForm({ invoice, onSaved }: MoneyFormProps) {
  const { formatMoney, t } = useI18n();
  const { currency, id } = invoice;
  const excess = -getBalance(invoice);
  const [amount, setAmount] = useState(toAmountInput(excess, currency));
  const [refundedAt, setRefundedAt] = useState(getToday);
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [createRefund, { isLoading }] = useCreateRefundMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    const refunded = toMinorUnits(amount, currency);

    if (refunded === null || refunded > excess) {
      throw new Error(
        t("Enter at most {amount}.", { amount: formatMoney(excess, currency) }),
      );
    }

    await createRefund({
      id,
      body: {
        amount: refunded,
        refundedAt: `${refundedAt}T00:00:00.000Z`,
        reason,
        reference: reference.trim() || undefined,
        remainingAfter: refunded - excess,
      },
    }).unwrap();

    return t("Refund recorded.");
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
        {t(
          "RevenueOps does not transfer the money. Do it with your bank first, then record it here.",
        )}
      </p>
      <FormField
        hint={t("{excess} to give back.", {
          excess: formatMoney(excess, currency),
        })}
        inputMode="decimal"
        label={t("Amount in {currency}", { currency })}
        onChange={setAmount}
        required
        value={amount}
      />
      <FormField
        label={t("Date")}
        max={getToday()}
        onChange={setRefundedAt}
        required
        type="date"
        value={refundedAt}
      />
      <FormField
        label={t("Reason")}
        maxLength={500}
        onChange={setReason}
        required
        value={reason}
      />
      <FormField
        label={t("Reference of the transfer")}
        maxLength={200}
        onChange={setReference}
        value={reference}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Record refund")}</SubmitButton>
    </form>
  );
}

export type CanceledMoney = { type: "payment" | "refund"; id: number };

export function CancelMoneyForm({
  invoice,
  money: { id, type },
  onSaved,
}: MoneyFormProps & { money: CanceledMoney }) {
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [cancelPayment, payment] = useCancelPaymentMutation();
  const [cancelRefund, refund] = useCancelRefundMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    if (type === "payment") {
      await cancelPayment({ id, reason }).unwrap();
      return t("Payment canceled.");
    }

    await cancelRefund({ invoiceId: invoice.id, id, reason }).unwrap();
    return t("Refund canceled.");
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-600">
        {type === "payment"
          ? t(
              "For a payment recorded by mistake, or returned by the bank. The invoice is due again. The payment stays in the history. To correct it, cancel it, then record the right one.",
            )
          : t(
              "For a refund recorded by mistake. The money is to give back again. The refund stays in the history.",
            )}
      </p>
      <FormField
        label={t("Reason")}
        maxLength={500}
        onChange={setReason}
        required
        value={reason}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={payment.isLoading || refund.isLoading}>
        {type === "payment"
          ? t("Cancel this payment")
          : t("Cancel this refund")}
      </SubmitButton>
    </form>
  );
}
