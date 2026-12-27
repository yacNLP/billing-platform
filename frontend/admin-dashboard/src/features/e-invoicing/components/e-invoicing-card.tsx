"use client";

import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import { EInvoicingAccountForm } from "@/features/e-invoicing/components/e-invoicing-account-form";
import { MissingItems } from "@/features/e-invoicing/components/missing-items";
import {
  useDisconnectEInvoicingMutation,
  useGetEInvoicingQuery,
  useSyncEInvoicingMutation,
} from "@/features/e-invoicing/e-invoicing-api";
import { useI18n } from "@/i18n/i18n";
import { useAppSelector } from "@/store/hooks";

const secondaryClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

/** Where the company connects its account at the approved platform. */
export function EInvoicingCard() {
  const { formatDateTime, getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const isAdmin = useAppSelector(selectCanMutateBilling);
  const { data } = useGetEInvoicingQuery();
  const [sync, { isLoading: isSyncing }] = useSyncEInvoicingMutation();
  const [disconnect, { isLoading: isDisconnecting }] =
    useDisconnectEInvoicingMutation();
  const [isEditing, setIsEditing] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);

  if (!data) {
    return null;
  }

  const { account, customersToComplete, missing, platform } = data;

  async function run(action: () => Promise<string>) {
    try {
      showToast(await action());
    } catch (error) {
      showToast(
        getErrorMessage(error, t("The platform does not answer.")),
        "error",
      );
    }
  }

  return (
    <section
      aria-labelledby="e-invoicing"
      className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h3
          className="text-xl font-semibold tracking-tight text-slate-950"
          id="e-invoicing"
        >
          {t("Electronic invoicing")}
        </h3>
        <span
          className={`rounded-full border px-3 py-1 text-sm font-medium ${
            account
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-slate-200 bg-slate-100 text-slate-700"
          }`}
        >
          {account ? t("Connected") : t("Not connected")}
        </span>
        {platform && !platform.isLive ? (
          <span className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-sm font-medium text-violet-800">
            {t("Test mode: nothing is officially issued")}
          </span>
        ) : null}
      </div>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
        {platform
          ? t(
              "Your invoices to French companies go through {name}, an account that you open in your own name. It delivers them and tells you what becomes of them.",
              { name: platform.name },
            )
          : t(
              "RevenueOps is not connected to an approved platform yet. You can already complete what electronic invoices need, and download each one as an XML file.",
            )}
      </p>
      {account ? (
        <p className="mt-2 text-sm text-slate-600">
          {account.isAutomatic
            ? t("Sent automatically, for the documents issued since {date}.", {
                date: formatDateTime(account.sendsFrom),
              })
            : t("Sent by hand, from the page of each invoice.")}{" "}
          {account.lastSyncAt
            ? t("Last exchange: {date}.", {
                date: formatDateTime(account.lastSyncAt),
              })
            : null}
        </p>
      ) : null}

      {missing.length > 0 || customersToComplete > 0 ? (
        <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          {missing.length > 0 ? (
            <>
              <p className="text-sm font-medium text-amber-900">
                {t("Your settings lack:")}
              </p>
              <MissingItems items={missing} />
            </>
          ) : null}
          {customersToComplete > 0 ? (
            <p
              className={`text-sm text-amber-900 ${missing.length > 0 ? "mt-3" : ""}`}
            >
              {t(
                "Customers without a SIREN or a full address: {customersToComplete}. Complete them before their next invoice.",
                { customersToComplete },
              )}
            </p>
          ) : null}
        </div>
      ) : null}

      {isAdmin && isConfirming ? (
        <div className="mt-5">
          <ConfirmActionPanel
            confirmLabel={t("Disconnect")}
            isLoading={isDisconnecting}
            message={t(
              "Nothing is sent nor followed any more, and the secret is forgotten. What was sent stays with its history.",
            )}
            onCancel={() => setIsConfirming(false)}
            onConfirm={() =>
              run(async () => {
                await disconnect().unwrap();
                setIsConfirming(false);
                return t("Electronic invoicing disconnected.");
              })
            }
            title={t("Disconnect the platform?")}
            variant="danger"
          />
        </div>
      ) : isAdmin && platform ? (
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            className={
              account
                ? secondaryClassName
                : "rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
            }
            onClick={() => setIsEditing(true)}
            type="button"
          >
            {account
              ? t("Change the connection")
              : t("Connect {name}", { name: platform.name })}
          </button>
          {account ? (
            <>
              <button
                className={secondaryClassName}
                disabled={isSyncing}
                onClick={() =>
                  run(async () => {
                    const { failed } = await sync().unwrap();

                    if (failed > 0) {
                      throw new Error();
                    }

                    return t("Statuses up to date.");
                  })
                }
                type="button"
              >
                {isSyncing ? t("Exchanging...") : t("Exchange now")}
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

      {platform ? (
        <AdminDrawer
          isOpen={isEditing}
          onClose={() => setIsEditing(false)}
          title={t("Electronic invoicing")}
        >
          <EInvoicingAccountForm
            account={account}
            onSaved={(message) => {
              setIsEditing(false);
              showToast(message);
            }}
            platformName={platform.name}
          />
        </AdminDrawer>
      ) : null}
    </section>
  );
}
