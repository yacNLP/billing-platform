"use client";

import { useState } from "react";

import { useToast } from "@/components/admin/toast-provider";
import { useGetAccountQuery } from "@/features/account/account-api";
import { useCan } from "@/features/auth/use-can";
import { AcceptTermsField } from "@/features/legal/accept-terms-field";
import { TERMS_VERSION } from "@/features/legal/documents";
import {
  useAcceptTermsMutation,
  useGetWorkspaceTermsQuery,
} from "@/features/workspace/workspace-api";
import { useI18n } from "@/i18n/i18n";

/** For a company older than the terms, or than their last version. */
export function TermsBanner() {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const canManage = useCan()("workspace.manage");
  const { data: account } = useGetAccountQuery();
  const { data: terms } = useGetWorkspaceTermsQuery(undefined, {
    skip: !canManage || !account || Boolean(account.supportUntil),
  });
  const [accept, { isLoading }] = useAcceptTermsMutation();
  const [isAccepted, setIsAccepted] = useState(false);

  if (!canManage || !terms || terms.accepted) {
    return null;
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-[1.5rem] border border-amber-200 bg-amber-50 px-5 py-4 text-amber-950 sm:flex-row sm:items-center sm:justify-between"
      onSubmit={async (event) => {
        event.preventDefault();

        try {
          await accept({ version: TERMS_VERSION }).unwrap();
          showToast(t("Terms of service accepted."));
        } catch (error) {
          showToast(
            getErrorMessage(error, t("Unable to save. Try again.")),
            "error",
          );
        }
      }}
    >
      <AcceptTermsField isAccepted={isAccepted} onChange={setIsAccepted} />
      <button
        className="shrink-0 rounded-xl border border-current bg-white px-4 py-2 text-sm font-medium transition hover:bg-slate-50 disabled:opacity-60"
        disabled={isLoading}
        type="submit"
      >
        {t("Accept")}
      </button>
    </form>
  );
}
