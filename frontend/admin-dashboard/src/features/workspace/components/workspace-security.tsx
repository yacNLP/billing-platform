"use client";

import { useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { useToast } from "@/components/admin/toast-provider";
import { useGetAccountQuery } from "@/features/account/account-api";
import {
  useGetWorkspaceSecurityQuery,
  useUpdateWorkspaceSecurityMutation,
} from "@/features/workspace/workspace-api";
import { useI18n } from "@/i18n/i18n";

/** Asks each member for a second factor. */
export function WorkspaceSecurity() {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const { data: account } = useGetAccountQuery();
  const { data } = useGetWorkspaceSecurityQuery();
  const [update, { isLoading }] = useUpdateWorkspaceSecurityMutation();
  const [isConfirming, setIsConfirming] = useState(false);

  if (!data || !account?.twoFactor.isAvailable) {
    return null;
  }

  const { membersWithoutTwoFactor: missing, requiresTwoFactor } = data;

  async function save() {
    try {
      await update({ requiresTwoFactor: !requiresTwoFactor }).unwrap();
      setIsConfirming(false);
      showToast(t("Security settings updated."));
    } catch (error) {
      showToast(
        getErrorMessage(error, t("Unable to save. Try again.")),
        "error",
      );
    }
  }

  return (
    <section
      aria-labelledby="workspace-security"
      className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8"
    >
      <h3
        className="text-xl font-semibold tracking-tight text-slate-950"
        id="workspace-security"
      >
        {t("Security of the team")}
      </h3>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
        {requiresTwoFactor
          ? t(
              "Each member needs two-factor authentication to open this company.",
            )
          : t(
              "You can ask each member for two-factor authentication: a password that leaks is then not enough to get in.",
            )}{" "}
        {missing > 0
          ? t(
              "{count} member has not turned it on yet.|{count} members have not turned it on yet.",
              { count: missing },
            )
          : t("Every member has turned it on.")}
      </p>
      <div className="mt-5">
        {isConfirming ? (
          <ConfirmActionPanel
            confirmLabel={
              requiresTwoFactor ? t("Stop asking for it") : t("Ask for it")
            }
            isLoading={isLoading}
            message={
              requiresTwoFactor
                ? t("A password alone will then open this company again.")
                : t(
                    "The members without it see nothing of this company until they turn it on.",
                  )
            }
            onCancel={() => setIsConfirming(false)}
            onConfirm={save}
            title={
              requiresTwoFactor
                ? t("Stop asking for two-factor authentication?")
                : t("Ask each member for two-factor authentication?")
            }
          />
        ) : (
          <button
            className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            onClick={() => setIsConfirming(true)}
            type="button"
          >
            {requiresTwoFactor
              ? t("Stop asking for two-factor authentication")
              : t("Ask for two-factor authentication")}
          </button>
        )}
      </div>
    </section>
  );
}
