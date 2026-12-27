"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import {
  useDisconnectPaymentAccountMutation,
  useGetPaymentAccountQuery,
  useRefreshPaymentAccountMutation,
  useStartOnboardingMutation,
} from "@/features/online-payments/online-payments-api";
import type { PaymentAccount } from "@/features/online-payments/types";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { useAppSelector } from "@/store/hooks";

const primaryClassName =
  "rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60";
const secondaryClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

function describe(account: PaymentAccount): {
  className: string;
  label: MessageKey;
  message: MessageKey;
} {
  if (!account.isConnected) {
    return {
      className: "border-slate-200 bg-slate-100 text-slate-700",
      label: "Not connected",
      message:
        "Connect a Stripe account so that your customers can pay their invoices online, by card or direct debit. The money goes straight to your account: RevenueOps never holds it. Stripe charges you its own fees.",
    };
  }

  if (account.chargesEnabled) {
    return {
      className: "border-emerald-200 bg-emerald-50 text-emerald-700",
      label: "Active",
      message: account.payoutsEnabled
        ? "Your customers can pay online, and Stripe pays the money out to your bank."
        : "Your customers can pay online, but Stripe cannot pay the money out to your bank yet. Complete your account.",
    };
  }

  return {
    className: "border-amber-200 bg-amber-50 text-amber-900",
    label: account.detailsSubmitted ? "Being checked" : "To complete",
    message: account.detailsSubmitted
      ? "Stripe is checking your account. Online payments start as soon as it is accepted."
      : "Your Stripe account is not complete yet, so nobody can pay online.",
  };
}

/** Where the company connects the account that receives its money. */
export function PaymentAccountCard() {
  const { getErrorMessage, t } = useI18n();
  const isAdmin = useAppSelector(selectCanMutateBilling);
  const { showToast } = useToast();
  const isBack = useSearchParams().has("stripe");
  const { data: account } = useGetPaymentAccountQuery();
  const [refresh, { isLoading: isRefreshing }] =
    useRefreshPaymentAccountMutation();
  const [startOnboarding, { isLoading: isOpening }] =
    useStartOnboardingMutation();
  const [disconnect, { isLoading: isDisconnecting }] =
    useDisconnectPaymentAccountMutation();
  const [isConfirming, setIsConfirming] = useState(false);
  const hasRefreshed = useRef(false);

  useEffect(() => {
    // Back from Stripe, which may tell the server later.
    if (isBack && isAdmin && !hasRefreshed.current) {
      hasRefreshed.current = true;
      void refresh();
    }
  }, [isAdmin, isBack, refresh]);

  if (!account?.isAvailable) {
    return null;
  }

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
    } catch (error) {
      showToast(getErrorMessage(error, t("Stripe does not answer.")), "error");
    }
  }

  const { className, label, message } = describe(account);
  const needsDetails =
    account.isConnected && !(account.chargesEnabled && account.payoutsEnabled);

  return (
    <section
      aria-labelledby="online-payments"
      className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3
          className="text-xl font-semibold tracking-tight text-slate-950"
          id="online-payments"
        >
          {t("Online payments")}
        </h3>
        <span
          className={`rounded-full border px-3 py-1 text-sm font-medium ${className}`}
        >
          {t(label)}
        </span>
        {account.isTestMode ? (
          <span className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-sm font-medium text-violet-800">
            {t("Test mode: no real money")}
          </span>
        ) : null}
      </div>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
        {t(message)}
      </p>
      {account.stripeAccountId ? (
        <p className="mt-2 break-all text-sm text-slate-600">
          {t("Stripe account: {id}", { id: account.stripeAccountId })}
        </p>
      ) : null}

      {isAdmin && isConfirming ? (
        <div className="mt-5">
          <ConfirmActionPanel
            confirmLabel={t("Disconnect Stripe")}
            isLoading={isDisconnecting}
            message={t(
              "Nobody can pay online any more, and automatic payments stop. Your Stripe account stays yours, with its money. You can connect it again later.",
            )}
            onCancel={() => setIsConfirming(false)}
            onConfirm={() =>
              run(async () => {
                await disconnect().unwrap();
                setIsConfirming(false);
                showToast(t("Stripe disconnected."));
              })
            }
            title={t("Disconnect Stripe?")}
            variant="danger"
          />
        </div>
      ) : isAdmin ? (
        <div className="mt-5 flex flex-wrap gap-3">
          {!account.isConnected || needsDetails ? (
            <button
              className={primaryClassName}
              disabled={isOpening}
              onClick={() =>
                run(async () => {
                  const { url } = await startOnboarding().unwrap();
                  window.location.assign(url);
                })
              }
              type="button"
            >
              {isOpening
                ? t("Opening Stripe...")
                : account.isConnected
                  ? t("Complete my account")
                  : t("Connect Stripe")}
            </button>
          ) : null}
          {account.isConnected ? (
            <>
              <button
                className={secondaryClassName}
                disabled={isRefreshing}
                onClick={() => run(() => refresh().unwrap())}
                type="button"
              >
                {isRefreshing ? t("Checking...") : t("Check the status")}
              </button>
              <button
                className={secondaryClassName}
                onClick={() => setIsConfirming(true)}
                type="button"
              >
                {t("Disconnect")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
