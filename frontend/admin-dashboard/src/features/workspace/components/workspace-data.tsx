"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { useGetAccountQuery } from "@/features/account/account-api";
import { clearSession } from "@/features/auth/auth-slice";
import { useExport } from "@/features/data-export/use-export";
import { useCloseWorkspaceMutation } from "@/features/workspace/workspace-api";
import { baseApi } from "@/store/api/base-api";
import { useAppDispatch } from "@/store/hooks";

/** Leaving with the data, and closing the workspace. For the admins. */
export function WorkspaceData({ companyName }: { companyName: string }) {
  const { t } = useI18n();
  const [isClosing, setIsClosing] = useState(false);
  const { isLoading, save } = useExport();
  const { data: account } = useGetAccountQuery();

  return (
    <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] sm:p-8">
      <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
        {t("Workspace data")}
      </h2>
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <h3 className="text-lg font-semibold text-slate-950">
            {t("Export everything")}
          </h3>
          <p className="text-sm leading-6 text-slate-600">
            {t(
              "A ZIP archive with all the data of the workspace, and the PDF of each invoice and credit note. It holds personal data: keep it in a safe place.",
            )}
          </p>
          <button
            className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isLoading}
            onClick={() =>
              save({ path: "/exports/workspace" }, "revenueops.zip")
            }
            type="button"
          >
            {isLoading ? t("Exporting...") : t("Download the archive")}
          </button>
        </div>
        <div className="space-y-4">
          <h3 className="text-lg font-semibold text-slate-950">
            {t("Close the workspace")}
          </h3>
          <p className="text-sm leading-6 text-slate-600">
            {t(
              "Nobody can sign in any more, and nothing is billed nor sent. The data is kept, not deleted. Export it first.",
            )}
          </p>
          {account?.isOwner ? (
            <button
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100"
              onClick={() => setIsClosing(true)}
              type="button"
            >
              {t("Close the workspace")}
            </button>
          ) : (
            <p className="text-sm font-medium text-slate-700">
              {t("Only the owner of the workspace can close it.")}
            </p>
          )}
        </div>
      </div>

      <AdminDrawer
        description={t(
          "All the members are signed out at once. The subscriptions are not billed any more, and your customers are not told.",
        )}
        isOpen={isClosing}
        onClose={() => setIsClosing(false)}
        title={t("Close the workspace")}
      >
        <CloseForm companyName={companyName} />
      </AdminDrawer>
    </section>
  );
}

function CloseForm({ companyName }: { companyName: string }) {
  const { t } = useI18n();
  const dispatch = useAppDispatch();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [closeWorkspace, { isLoading }] = useCloseWorkspaceMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(
    async () => {
      await closeWorkspace({
        companyName: name.trim(),
        currentPassword: password,
      }).unwrap();
      return "";
    },
    () => {
      dispatch(clearSession());
      dispatch(baseApi.util.resetApiState());
    },
  );

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        autoComplete="off"
        hint={t("Type {companyName} to confirm.", { companyName })}
        label={t("Name of the company")}
        onChange={setName}
        required
        value={name}
      />
      <FormField
        autoComplete="current-password"
        label={t("Your password")}
        onChange={setPassword}
        required
        type="password"
        value={password}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>
        {t("Close the workspace")}
      </SubmitButton>
    </form>
  );
}
