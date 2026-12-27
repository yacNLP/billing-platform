"use client";

import { useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { useToast } from "@/components/admin/toast-provider";
import type { InvoiceDetails } from "@/features/invoices/types";
import {
  useGetPaymentAccountQuery,
  useGetPaymentLinkMutation,
  useRenewPaymentLinkMutation,
} from "@/features/online-payments/online-payments-api";
import { useI18n } from "@/i18n/i18n";

const buttonClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

/** The secret address where the customer sees and pays the invoice. */
export function PaymentLink({ invoice }: { invoice: InvoiceDetails }) {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const { data: account } = useGetPaymentAccountQuery();
  const [getLink, { isLoading }] = useGetPaymentLinkMutation();
  const [renewLink, { isLoading: isRenewing }] = useRenewPaymentLinkMutation();
  const [isConfirming, setIsConfirming] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  if (!account?.isConnected) {
    return null;
  }

  async function copy(read: () => Promise<{ url: string }>) {
    try {
      const link = await read();
      // Shown too: some browsers refuse to write in the clipboard.
      setUrl(link.url);
      setIsConfirming(false);
      await navigator.clipboard
        .writeText(link.url)
        .then(() => showToast(t("Link copied.")))
        .catch(() => undefined);
    } catch (error) {
      showToast(getErrorMessage(error, t("Unable to get the link.")), "error");
    }
  }

  const isProcessing = invoice.onlinePayments.some(
    ({ status }) => status === "PROCESSING",
  );

  return (
    <div className="mt-5 border-t border-[var(--color-border)] pt-4">
      <h4 className="text-sm font-semibold text-slate-950">
        {t("Payment page")}
      </h4>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        {isProcessing
          ? t(
              "The customer has paid. The bank takes a few days to send the money.",
            )
          : account.chargesEnabled
            ? t(
                "Whoever has this link can see this invoice, and pay it. Our emails include it.",
              )
            : t(
                "Whoever has this link can see this invoice. Paying needs your Stripe account to be active.",
              )}
      </p>
      {isConfirming ? (
        <div className="mt-3">
          <ConfirmActionPanel
            confirmLabel={t("Replace the link")}
            isLoading={isRenewing}
            message={t(
              "The current link stops working at once, also in the emails already sent.",
            )}
            onCancel={() => setIsConfirming(false)}
            onConfirm={() => copy(() => renewLink(invoice.id).unwrap())}
            title={t("Replace the link?")}
          />
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <button
            className={buttonClassName}
            disabled={isLoading}
            onClick={() => copy(() => getLink(invoice.id).unwrap())}
            type="button"
          >
            {t("Copy the payment link")}
          </button>
          <button
            className={buttonClassName}
            onClick={() => setIsConfirming(true)}
            type="button"
          >
            {t("Replace the link")}
          </button>
        </div>
      )}
      {url ? (
        <input
          aria-label={t("Payment link")}
          className="mt-3 w-full rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700"
          onFocus={(event) => event.target.select()}
          readOnly
          value={url}
        />
      ) : null}
    </div>
  );
}
