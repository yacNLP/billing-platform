"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { FormError } from "@/components/admin/form-field";
import { useVerifyEmailMutation } from "@/features/auth/auth-api";
import { AuthCard } from "@/features/auth/components/auth-card";
import { getErrorMessage } from "@/lib/api-error";

export function VerifyEmail() {
  const token = useSearchParams().get("token") ?? "";
  const [verifyEmail, { isLoading, isSuccess }] = useVerifyEmailMutation();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleVerify() {
    setErrorMessage(null);

    try {
      await verifyEmail({ token }).unwrap();
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, "Unable to confirm this address. Try again later."),
      );
    }
  }

  if (isSuccess) {
    return (
      <AuthCard
        description="You can now use this address to sign in and to receive our emails."
        title="Address confirmed"
      >
        <Link
          className="block w-full rounded-2xl bg-slate-950 px-4 py-3 text-center text-sm font-medium text-white transition hover:bg-slate-800"
          href="/dashboard"
        >
          Open RevenueOps
        </Link>
      </AuthCard>
    );
  }

  // A button, because mail filters open the links before the reader does.
  return (
    <AuthCard
      description="Confirm that this email address is yours."
      title="Confirm your email address"
    >
      <FormError message={errorMessage} />
      <button
        className="w-full rounded-2xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isLoading}
        onClick={handleVerify}
        type="button"
      >
        {isLoading ? "Confirming..." : "Confirm my address"}
      </button>
    </AuthCard>
  );
}
