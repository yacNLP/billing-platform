"use client";

import { useState } from "react";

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
import { formatMoney, toAmountInput, toMinorUnits } from "@/lib/money";

type MoneyFormProps = {
  invoice: InvoiceDetails;
  onSaved: (message: string) => void;
};

const getToday = () => new Date().toISOString().slice(0, 10);

/** Records money already given back: nothing is transferred from here. */
export function RefundForm({ invoice, onSaved }: MoneyFormProps) {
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
      throw new Error(`Enter at most ${formatMoney(excess, currency)}.`);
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

    return "Refund recorded.";
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
        RevenueOps does not transfer the money. Do it with your bank first, then
        record it here.
      </p>
      <FormField
        hint={`${formatMoney(excess, currency)} to give back.`}
        inputMode="decimal"
        label={`Amount in ${currency}`}
        onChange={setAmount}
        required
        value={amount}
      />
      <FormField
        label="Date"
        max={getToday()}
        onChange={setRefundedAt}
        required
        type="date"
        value={refundedAt}
      />
      <FormField
        label="Reason"
        maxLength={500}
        onChange={setReason}
        required
        value={reason}
      />
      <FormField
        label="Reference of the transfer"
        maxLength={200}
        onChange={setReference}
        value={reference}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>Record refund</SubmitButton>
    </form>
  );
}

export type CanceledMoney = { type: "payment" | "refund"; id: number };

export function CancelMoneyForm({
  invoice,
  money: { id, type },
  onSaved,
}: MoneyFormProps & { money: CanceledMoney }) {
  const [reason, setReason] = useState("");
  const [cancelPayment, payment] = useCancelPaymentMutation();
  const [cancelRefund, refund] = useCancelRefundMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    if (type === "payment") {
      await cancelPayment({ id, reason }).unwrap();
      return "Payment canceled.";
    }

    await cancelRefund({ invoiceId: invoice.id, id, reason }).unwrap();
    return "Refund canceled.";
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-600">
        {type === "payment"
          ? "For a payment recorded by mistake, or returned by the bank. The invoice is due again. The payment stays in the history. To correct it, cancel it, then record the right one."
          : "For a refund recorded by mistake. The money is to give back again. The refund stays in the history."}
      </p>
      <FormField
        label="Reason"
        maxLength={500}
        onChange={setReason}
        required
        value={reason}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={payment.isLoading || refund.isLoading}>
        {type === "payment" ? "Cancel this payment" : "Cancel this refund"}
      </SubmitButton>
    </form>
  );
}
