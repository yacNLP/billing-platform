"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

import { useI18n } from "@/i18n/i18n";
import { applyAuthenticatedSession } from "@/features/auth/auth-actions";
import { useLoginMutation } from "@/features/auth/auth-api";
import { SecondFactorForm } from "@/features/auth/components/second-factor-form";
import { buildSessionFromToken } from "@/features/auth/session";
import { getErrorStatus } from "@/lib/error-status";
import { useAppDispatch } from "@/store/hooks";

export function LoginForm() {
  const { getErrorMessage, t } = useI18n();
  const dispatch = useAppDispatch();
  const [login, { isLoading }] = useLoginMutation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [secondFactorToken, setSecondFactorToken] = useState<string | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function openSession(accessToken: string) {
    const session = buildSessionFromToken(accessToken);

    if (session) {
      applyAuthenticatedSession(dispatch, session);
    } else {
      setErrorMessage(t("Received an invalid access token."));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    try {
      const response = await login({ email, password }).unwrap();

      if ("secondFactorToken" in response) {
        setSecondFactorToken(response.secondFactorToken);
      } else {
        openSession(response.accessToken);
      }
    } catch (error) {
      const fallback = t("Unable to sign in with these credentials.");
      setErrorMessage(
        getErrorStatus(error) === 401
          ? fallback
          : getErrorMessage(error, fallback),
      );
    }
  }

  if (secondFactorToken) {
    return (
      <SecondFactorForm
        onExpired={(message) => {
          setSecondFactorToken(null);
          setPassword("");
          setErrorMessage(message);
        }}
        onSignedIn={openSession}
        token={secondFactorToken}
      />
    );
  }

  return (
    <div className="w-full max-w-md rounded-3xl border border-[var(--color-border)] bg-white p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)]">
      <div className="space-y-3">
        <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
          {t("RevenueOps Platform")}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-950">
          {t("Workspace sign in")}
        </h1>
        <p className="text-sm leading-6 text-slate-600">
          {t("Sign in to access your RevenueOps workspace.")}
        </p>
      </div>

      <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
        <label className="block space-y-2">
          <span className="text-sm font-medium text-slate-700">
            {t("Email")}
          </span>
          <input
            autoComplete="email"
            className="w-full rounded-2xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
        </label>

        <label className="block space-y-2">
          <span className="text-sm font-medium text-slate-700">
            {t("Password")}
          </span>
          <input
            autoComplete="current-password"
            className="w-full rounded-2xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
        </label>

        <div className="text-right">
          <Link
            className="text-sm font-medium text-[var(--color-accent)] hover:underline"
            href="/forgot-password"
          >
            {t("Forgot password?")}
          </Link>
        </div>

        {errorMessage ? (
          <p
            className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            role="alert"
          >
            {errorMessage}
          </p>
        ) : null}

        <button
          className="w-full rounded-2xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isLoading}
          type="submit"
        >
          {isLoading ? t("Signing in...") : t("Sign in")}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-600">
        {t("New to RevenueOps?")}{" "}
        <Link
          className="font-medium text-[var(--color-accent)] hover:underline"
          href="/signup"
        >
          {t("Create a workspace")}
        </Link>
      </p>
    </div>
  );
}
