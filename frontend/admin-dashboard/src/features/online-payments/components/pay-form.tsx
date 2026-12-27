"use client";

import { useState } from "react";

import { FormError } from "@/components/admin/form-field";
import type { InvoiceStatus } from "@/features/invoices/types";
import { useI18n } from "@/i18n/i18n";
import type { MessageKey } from "@/i18n/create-i18n";

/** Leads the customer to the page of Stripe where they pay an invoice. */
export function PayForm({
  amount,
  companyName,
  consentText,
  isAutoPayEnabled,
  start,
}: {
  amount: string;
  companyName: string;
  /** What the customer accepts, and how to change their mind. */
  consentText: MessageKey;
  isAutoPayEnabled: boolean;
  start: (savesMethod: boolean) => Promise<{ url: string }>;
}) {
  const { getErrorMessage, t } = useI18n();
  const [savesMethod, setSavesMethod] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function pay() {
    setErrorMessage(null);
    setIsLeaving(true);

    try {
      const { url } = await start(savesMethod);
      window.location.assign(url);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Try again in a moment.")));
      setIsLeaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {isAutoPayEnabled ? null : (
        <label className="flex items-start gap-3 text-sm leading-6 text-slate-700">
          <input
            checked={savesMethod}
            className="mt-1 h-4 w-4 shrink-0"
            onChange={(event) => setSavesMethod(event.target.checked)}
            type="checkbox"
          />
          <span>{t(consentText, { company: companyName })}</span>
        </label>
      )}
      <button
        className="w-full rounded-2xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isLeaving}
        onClick={pay}
        type="button"
      >
        {isLeaving
          ? t("Opening the payment page...")
          : t("Pay {amount}", { amount })}
      </button>
      <p className="text-center text-xs leading-5 text-slate-600">
        {t(
          "The payment page is run by Stripe. Neither RevenueOps nor {company} sees your card number.",
          { company: companyName },
        )}
      </p>
      <FormError message={errorMessage} />
    </div>
  );
}

/** Where the payment of an invoice is, in a sentence. */
export function PaymentStatus({
  invoice: { canPay, isPaymentProcessing, remainingAmount, status },
  isConfirming,
}: {
  invoice: {
    canPay: boolean;
    isPaymentProcessing: boolean;
    remainingAmount: number;
    status: InvoiceStatus;
  };
  isConfirming: boolean;
}) {
  const { t } = useI18n();
  const isPaid = status === "PAID";
  const message = isPaid
    ? t("This invoice is paid. Thank you.")
    : isPaymentProcessing
      ? t(
          "Your payment is on its way. The bank confirms it within a few days: there is nothing more to do.",
        )
      : isConfirming
        ? t("Your payment is being confirmed...")
        : status === "VOID" || remainingAmount === 0
          ? t("Nothing remains to pay on this invoice.")
          : canPay
            ? null
            : t(
                "This invoice cannot be paid online. Contact the company to pay it.",
              );

  return (
    <div aria-live="polite">
      {message ? (
        <p
          className={`rounded-xl border px-4 py-3 text-sm leading-6 ${
            isPaid
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-sky-200 bg-sky-50 text-sky-900"
          }`}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

export function TestModeNotice() {
  const { t } = useI18n();

  return (
    <p className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
      {t("Test mode: no real money")}
    </p>
  );
}
