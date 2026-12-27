"use client";

import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import {
  FormError,
  SelectField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useToast } from "@/components/admin/toast-provider";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  useGetSupportAccessQuery,
  useGrantSupportAccessMutation,
  useRevokeSupportAccessMutation,
} from "@/features/workspace-plan/workspace-plan-api";
import { useI18n } from "@/i18n/i18n";

/** Nobody at RevenueOps reads a workspace that has not asked for help. */
export function SupportAccessCard() {
  const { formatDateTime, getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const [isOpening, setIsOpening] = useState(false);
  const { data: access } = useGetSupportAccessQuery();
  const [revoke, { isLoading: isRevoking }] = useRevokeSupportAccessMutation();

  if (!access) {
    return null;
  }

  return (
    <section
      aria-labelledby="support-access"
      className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8"
    >
      <h3
        className="text-xl font-semibold tracking-tight text-slate-950"
        id="support-access"
      >
        {t("Access of the support")}
      </h3>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
        {t(
          "The RevenueOps support cannot see your data. When you need help, let it read this workspace for a time: it changes nothing, exports nothing, and each visit is in your audit logs.",
        )}
      </p>
      {access.expiresAt ? (
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <p className="text-sm font-medium text-slate-950">
            {t("Open until {date}", { date: formatDateTime(access.expiresAt) })}
          </p>
          <button
            className="rounded-xl border border-red-200 bg-white px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-60"
            disabled={isRevoking}
            onClick={async () => {
              try {
                await revoke().unwrap();
                showToast(t("The support no longer has access."));
              } catch (error) {
                showToast(
                  getErrorMessage(error, t("Unable to save. Try again.")),
                  "error",
                );
              }
            }}
            type="button"
          >
            {t("End the access now")}
          </button>
        </div>
      ) : (
        <button
          className="mt-5 rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          onClick={() => setIsOpening(true)}
          type="button"
        >
          {t("Give access")}
        </button>
      )}

      <AdminDrawer
        description={t(
          "It reads what an admin reads, including your customers and invoices. You can end it at any time.",
        )}
        isOpen={isOpening}
        onClose={() => setIsOpening(false)}
        title={t("Give access to the support")}
      >
        <GrantForm onGranted={() => setIsOpening(false)} />
      </AdminDrawer>
    </section>
  );
}

function GrantForm({ onGranted }: { onGranted: () => void }) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [hours, setHours] = useState("24");
  const [grant, { isLoading }] = useGrantSupportAccessMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(
    async () => {
      await grant(Number(hours)).unwrap();
      return t("The support can read this workspace.");
    },
    (message) => {
      showToast(message);
      onGranted();
    },
  );

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <SelectField
        label={t("Duration")}
        onChange={setHours}
        options={[
          { label: t("1 hour"), value: "1" },
          { label: t("24 hours"), value: "24" },
          { label: t("3 days"), value: "72" },
        ]}
        value={hours}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Give access")}</SubmitButton>
    </form>
  );
}
