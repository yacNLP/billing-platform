"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { applyAuthenticatedSession } from "@/features/auth/auth-actions";
import { useSignupMutation } from "@/features/auth/auth-api";
import { buildSessionFromToken } from "@/features/auth/session";
import { AcceptTermsField } from "@/features/legal/accept-terms-field";
import { TERMS_VERSION } from "@/features/legal/documents";
import { useGetPublicOffersQuery } from "@/features/workspace-plan/workspace-plan-api";
import { useAppDispatch } from "@/store/hooks";

function getSignupErrorMessage(error: unknown): MessageKey {
  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    error.status === 409
  ) {
    return "An account already exists with this email.";
  }

  return "Unable to create your workspace. Check the form and try again.";
}

export function SignupForm() {
  const { locale, t } = useI18n();
  const dispatch = useAppDispatch();
  const router = useRouter();
  const code = useSearchParams().get("offer");
  const { data: offers = [] } = useGetPublicOffersQuery();
  // The API chooses in the same way.
  const offer = offers.find((each) => each.code === code) ?? offers[0];
  const [signup, { isLoading }] = useSignupMutation();

  const [companyName, setCompanyName] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [billingEmail, setBillingEmail] = useState("");
  const [defaultCurrency, setDefaultCurrency] = useState("EUR");
  const [isAccepted, setIsAccepted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedCurrency = defaultCurrency.trim().toUpperCase();

    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      setErrorMessage(
        t("Default currency must be a 3-letter code, like EUR or USD."),
      );
      return;
    }

    try {
      const response = await signup({
        companyName: companyName.trim(),
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        acceptedTerms: TERMS_VERSION,
        locale,
        ...(offer ? { offer: offer.code } : {}),
        ...(billingEmail.trim()
          ? { billingEmail: billingEmail.trim().toLowerCase() }
          : {}),
        ...(normalizedCurrency ? { defaultCurrency: normalizedCurrency } : {}),
      }).unwrap();

      const session = buildSessionFromToken(response.accessToken);

      if (!session) {
        setErrorMessage(t("Received an invalid access token."));
        return;
      }

      applyAuthenticatedSession(dispatch, session);
      router.replace("/dashboard");
    } catch (error) {
      setErrorMessage(t(getSignupErrorMessage(error)));
    }
  }

  return (
    <div className="w-full max-w-xl rounded-3xl border border-[var(--color-border)] bg-white p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)]">
      <div className="space-y-3">
        <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
          {t("RevenueOps Platform")}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-950">
          {t("Create your workspace")}
        </h1>
        <p className="text-sm leading-6 text-slate-600">
          {t(
            "Set up your company workspace and first admin account. You can refine billing settings later from Settings.",
          )}
        </p>
        {offer ? (
          <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-900">
            {t(
              "{name}: {count} day free, without a payment card.|{name}: {count} days free, without a payment card.",
              { name: offer.name, count: offer.trialDays },
            )}{" "}
            <Link
              className="font-medium underline underline-offset-4"
              href="/pricing"
            >
              {t("See the offers")}
            </Link>
          </p>
        ) : null}
      </div>

      <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
        <label className="block space-y-2">
          <span className="text-sm font-medium text-slate-700">
            {t("Company name")}
          </span>
          <input
            autoComplete="organization"
            className="w-full rounded-2xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
            minLength={2}
            onChange={(event) => setCompanyName(event.target.value)}
            required
            type="text"
            value={companyName}
          />
        </label>

        <label className="block space-y-2">
          <span className="text-sm font-medium text-slate-700">
            {t("Your name")}
          </span>
          <input
            autoComplete="name"
            className="w-full rounded-2xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
            required
            type="text"
            value={name}
          />
        </label>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <label className="block space-y-2">
            <span className="text-sm font-medium text-slate-700">
              {t("Admin email")}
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
              autoComplete="new-password"
              className="w-full rounded-2xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
              minLength={8}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_10rem]">
          <label className="block space-y-2">
            <span className="text-sm font-medium text-slate-700">
              {t("Billing email")}{" "}
              <span className="font-normal text-slate-600">
                {t("optional")}
              </span>
            </span>
            <input
              autoComplete="email"
              className="w-full rounded-2xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
              onChange={(event) => setBillingEmail(event.target.value)}
              placeholder={t("Defaults to admin email")}
              type="email"
              value={billingEmail}
            />
          </label>

          <label className="block space-y-2">
            <span className="text-sm font-medium text-slate-700">
              {t("Currency")}
            </span>
            <input
              className="w-full rounded-2xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm uppercase text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
              maxLength={3}
              minLength={3}
              onChange={(event) =>
                setDefaultCurrency(event.target.value.toUpperCase())
              }
              pattern="[A-Za-z]{3}"
              type="text"
              value={defaultCurrency}
            />
          </label>
        </div>

        <AcceptTermsField isAccepted={isAccepted} onChange={setIsAccepted} />

        {errorMessage ? (
          <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMessage}
          </p>
        ) : null}

        <button
          className="w-full rounded-2xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isLoading}
          type="submit"
        >
          {isLoading ? t("Creating workspace...") : t("Create workspace")}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-600">
        {t("Already have a workspace?")}{" "}
        <Link
          className="font-medium text-[var(--color-accent)] hover:underline"
          href="/login"
        >
          {t("Sign in")}
        </Link>
      </p>
      <p className="mt-3 text-center text-sm text-slate-600">
        <Link className="hover:underline" href="/legal/privacy">
          {t("Privacy")}
        </Link>
      </p>
    </div>
  );
}
