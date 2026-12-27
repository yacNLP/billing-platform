"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { FormError } from "@/components/admin/form-field";
import { useVerifyEmailMutation } from "@/features/auth/auth-api";
import { AuthCard } from "@/features/auth/components/auth-card";

export function VerifyEmail() {
  const { getErrorMessage, t } = useI18n();
  const token = useSearchParams().get("token") ?? "";
  const [verifyEmail, { isLoading, isSuccess }] = useVerifyEmailMutation();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleVerify() {
    setErrorMessage(null);

    try {
      await verifyEmail({ token }).unwrap();
    } catch (error) {
      setErrorMessage(
        getErrorMessage(
          error,
          t("Unable to confirm this address. Try again later."),
        ),
      );
    }
  }

  if (isSuccess) {
    return (
      <AuthCard
        description={t(
          "You can now use this address to sign in and to receive our emails.",
        )}
        title={t("Address confirmed")}
      >
        <Link
          className="block w-full rounded-2xl bg-slate-950 px-4 py-3 text-center text-sm font-medium text-white transition hover:bg-slate-800"
          href="/dashboard"
        >
          {t("Open RevenueOps")}
        </Link>
      </AuthCard>
    );
  }

  // A button, because mail filters open the links before the reader does.
  return (
    <AuthCard
      description={t("Confirm that this email address is yours.")}
      title={t("Confirm your email address")}
    >
      <FormError message={errorMessage} />
      <button
        className="w-full rounded-2xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isLoading}
        onClick={handleVerify}
        type="button"
      >
        {isLoading ? t("Confirming...") : t("Confirm my address")}
      </button>
    </AuthCard>
  );
}
