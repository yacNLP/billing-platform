"use client";

import { useState, type FormEvent } from "react";

import { FormError, FormField } from "@/components/admin/form-field";
import { useConfirmSecondFactorMutation } from "@/features/auth/auth-api";
import { useI18n } from "@/i18n/i18n";
import { getErrorStatus } from "@/lib/error-status";

type SecondFactorFormProps = {
  /** Too late, or too many tries: the password is asked again. */
  onExpired: (message: string) => void;
  onSignedIn: (accessToken: string) => void;
  token: string;
};

/** After the password, for an account with two-factor authentication. */
export function SecondFactorForm({
  onExpired,
  onSignedIn,
  token,
}: SecondFactorFormProps) {
  const { getErrorMessage, t } = useI18n();
  const [confirm, { isLoading }] = useConfirmSecondFactorMutation();
  const [code, setCode] = useState("");
  const [isRecovery, setIsRecovery] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    try {
      const { accessToken } = await confirm({
        secondFactorToken: token,
        code: code.trim(),
      }).unwrap();
      onSignedIn(accessToken);
    } catch (error) {
      const message = getErrorMessage(error, t("Unable to check the code."));

      if (getErrorStatus(error) === 401 && isExpired(error)) {
        onExpired(message);
      } else {
        setErrorMessage(message);
      }
    }
  }

  return (
    <div className="w-full max-w-md rounded-3xl border border-[var(--color-border)] bg-white p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)]">
      <div className="space-y-3">
        <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
          {t("RevenueOps Platform")}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-950">
          {t("Two-factor authentication")}
        </h1>
        <p className="text-sm leading-6 text-slate-600">
          {isRecovery
            ? t(
                "Type one of the recovery codes that you kept. Each one works once.",
              )
            : t("Type the 6-digit code that your authentication app shows.")}
        </p>
      </div>
      <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
        <FormField
          autoComplete={isRecovery ? "off" : "one-time-code"}
          autoFocus
          inputMode={isRecovery ? "text" : "numeric"}
          key={isRecovery ? "recovery" : "code"}
          label={isRecovery ? t("Recovery code") : t("Code of the app")}
          onChange={setCode}
          required
          value={code}
        />
        <FormError message={errorMessage} />
        <button
          className="w-full rounded-2xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isLoading}
          type="submit"
        >
          {isLoading ? t("Signing in...") : t("Sign in")}
        </button>
      </form>
      <button
        className="mt-6 text-sm font-medium text-[var(--color-accent)] hover:underline"
        onClick={() => {
          setIsRecovery(!isRecovery);
          setCode("");
          setErrorMessage(null);
        }}
        type="button"
      >
        {isRecovery
          ? t("Use the code of the app")
          : t("I do not have my phone: use a recovery code")}
      </button>
    </div>
  );
}

function isExpired(error: unknown): boolean {
  const { data } = error as { data?: { message?: unknown } };

  return data?.message === "Sign in again";
}
