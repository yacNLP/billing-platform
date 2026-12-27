"use client";

import { useState } from "react";

import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { getBalance } from "@/features/invoices/remaining-amount";
import type { InvoiceDetails } from "@/features/invoices/types";
import { useCreateOnlineRefundMutation } from "@/features/online-payments/online-payments-api";
import { useI18n } from "@/i18n/i18n";
import { toAmountInput, toMinorUnits } from "@/lib/money";

type OnlineRefundFormProps = {
  invoice: InvoiceDetails;
  onSaved: (message: string) => void;
  payment: InvoiceDetails["payments"][number];
};

/** Really gives the money back, on the card or the account that paid. */
export function OnlineRefundForm({
  invoice,
  onSaved,
  payment,
}: OnlineRefundFormProps) {
  const { formatMoney, t } = useI18n();
  const { currency, id } = invoice;
  const excess = -getBalance(invoice);
  const max = Math.min(excess, payment.amount);
  const [amount, setAmount] = useState(toAmountInput(max, currency));
  const [reason, setReason] = useState("");
  const [createRefund, { isLoading }] = useCreateOnlineRefundMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    const refunded = toMinorUnits(amount, currency);

    if (refunded === null || refunded > max) {
      throw new Error(
        t("Enter at most {amount}.", { amount: formatMoney(max, currency) }),
      );
    }

    await createRefund({
      id,
      body: {
        amount: refunded,
        paymentId: payment.id,
        reason,
        remainingAfter: refunded - excess,
      },
    }).unwrap();

    return t("Refund sent.");
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
        {t(
          "Stripe sends the money back to the customer. This cannot be undone. Stripe usually keeps the fees of the payment.",
        )}
      </p>
      <FormField
        hint={t("{excess} to give back.", {
          excess: formatMoney(max, currency),
        })}
        inputMode="decimal"
        label={t("Amount in {currency}", { currency })}
        onChange={setAmount}
        required
        value={amount}
      />
      <FormField
        label={t("Reason")}
        maxLength={500}
        onChange={setReason}
        required
        value={reason}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>
        {t("Send the money back")}
      </SubmitButton>
    </form>
  );
}
