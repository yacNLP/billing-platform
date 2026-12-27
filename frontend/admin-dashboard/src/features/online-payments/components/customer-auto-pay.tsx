"use client";

import { useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import {
  useGetAutoPayQuery,
  useGetPaymentAccountQuery,
  useStopAutoPayMutation,
} from "@/features/online-payments/online-payments-api";
import { useI18n } from "@/i18n/i18n";
import { useAppSelector } from "@/store/hooks";

/** Only the customer can accept the automatic payments. An admin can stop them. */
export function CustomerAutoPay({ customerId }: { customerId: number }) {
  const { formatDate, getErrorMessage, t } = useI18n();
  const isAdmin = useAppSelector(selectCanMutateBilling);
  const { showToast } = useToast();
  const { data: account } = useGetPaymentAccountQuery();
  const { data: autoPay } = useGetAutoPayQuery(customerId);
  const [stop, { isLoading }] = useStopAutoPayMutation();
  const [isConfirming, setIsConfirming] = useState(false);

  if (!account?.isConnected || !autoPay) {
    return null;
  }

  async function handleStop() {
    try {
      await stop(customerId).unwrap();
      setIsConfirming(false);
      showToast(t("Automatic payments stopped."));
    } catch (error) {
      showToast(
        getErrorMessage(error, t("Unable to stop the automatic payments.")),
        "error",
      );
    }
  }

  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <h3 className="text-xl font-semibold tracking-tight text-slate-950">
        {t("Automatic payments")}
      </h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        {autoPay.isAutoPayEnabled && autoPay.autoPaySince
          ? t(
              "Accepted on {date} with {method}. Each invoice is charged on its due date.",
              {
                date: formatDate(autoPay.autoPaySince),
                method: autoPay.paymentMethodLabel ?? t("a saved method"),
              },
            )
          : t(
              "This customer pays each invoice. They can accept automatic payments when they pay online.",
            )}
      </p>
      {isAdmin && autoPay.isAutoPayEnabled ? (
        isConfirming ? (
          <div className="mt-5">
            <ConfirmActionPanel
              confirmLabel={t("Stop the automatic payments")}
              isLoading={isLoading}
              message={t("Only the customer can accept them again.")}
              onCancel={() => setIsConfirming(false)}
              onConfirm={handleStop}
              title={t("Stop the automatic payments?")}
            />
          </div>
        ) : (
          <button
            className="mt-5 rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            onClick={() => setIsConfirming(true)}
            type="button"
          >
            {t("Stop the automatic payments")}
          </button>
        )
      ) : null}
    </section>
  );
}
