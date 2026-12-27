"use client";

import { useState, type FormEvent } from "react";

import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { PublicCard } from "@/components/public/public-card";
import { clearHashToken } from "@/components/public/use-hash-token";
import { portalButtonClassName } from "@/features/portal/components/portal-ui";
import {
  useGetCompanyQuery,
  useOpenSessionMutation,
  useRequestLinkMutation,
} from "@/features/portal/portal-api";
import { useI18n } from "@/i18n/i18n";

/** Asks for the email of the customer, and sends them a link. */
export function RequestLink({ companyKey }: { companyKey: string }) {
  const { getErrorMessage, t } = useI18n();
  const { data, error, isLoading } = useGetCompanyQuery(companyKey);
  const [requestLink, { isLoading: isSending }] = useRequestLinkMutation();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (isLoading) {
    return <PublicCard title={t("Loading...")} />;
  }

  if (!data) {
    const isMissing = error && "status" in error && error.status === 404;

    return (
      <PublicCard
        title={
          isMissing
            ? t("This customer area does not exist")
            : t("Unable to load this page.")
        }
      >
        <p className="text-sm leading-6 text-slate-600">
          {isMissing
            ? t("Check the address, or ask the company that gave it to you.")
            : t("Try again in a moment.")}
        </p>
      </PublicCard>
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);

    try {
      await requestLink({ company: companyKey, email: email.trim() }).unwrap();
      setSentTo(email.trim());
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Try again in a moment.")));
    }
  }

  if (sentTo) {
    return (
      <PublicCard eyebrow={data.companyName} title={t("Check your emails")}>
        <p className="text-sm leading-6 text-slate-600" role="status">
          {t(
            "If {email} is the address that {company} has for you, a link has just left. It is valid for 30 minutes and works once.",
            { company: data.companyName, email: sentTo },
          )}
        </p>
        <button
          className={portalButtonClassName}
          onClick={() => setSentTo(null)}
          type="button"
        >
          {t("Use another address")}
        </button>
      </PublicCard>
    );
  }

  return (
    <PublicCard eyebrow={data.companyName} title={t("My customer area")}>
      <p className="text-sm leading-6 text-slate-600">
        {t(
          "Your invoices, payments and subscriptions. There is no password: we email you a link to sign in.",
        )}
      </p>
      <form className="space-y-5" onSubmit={handleSubmit}>
        <FormField
          autoComplete="email"
          hint={t("The address where you receive your invoices.")}
          label={t("Email")}
          maxLength={190}
          onChange={setEmail}
          required
          type="email"
          value={email}
        />
        <FormError message={errorMessage} />
        <SubmitButton isLoading={isSending} loadingLabel={t("Sending...")}>
          {t("Send me a link")}
        </SubmitButton>
      </form>
    </PublicCard>
  );
}

/**
 * A click opens the session, not the page: the programs that check the links of
 * the emails would otherwise use it up.
 */
export function OpenLink({
  companyKey,
  token,
}: {
  companyKey: string;
  token: string;
}) {
  const { getErrorMessage, t } = useI18n();
  const { data } = useGetCompanyQuery(companyKey);
  const [openSession, { isLoading }] = useOpenSessionMutation();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function open() {
    try {
      await openSession(token).unwrap();
      clearHashToken();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Try again in a moment.")));
    }
  }

  return (
    <PublicCard eyebrow={data?.companyName} title={t("My customer area")}>
      {errorMessage ? (
        <>
          <FormError message={errorMessage} />
          <button
            className={portalButtonClassName}
            onClick={clearHashToken}
            type="button"
          >
            {t("Ask for another link")}
          </button>
        </>
      ) : (
        <>
          <p className="text-sm leading-6 text-slate-600">
            {t(
              "This browser stays signed in for 7 days, or until you sign out.",
            )}
          </p>
          <button
            className="w-full rounded-2xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-60"
            disabled={isLoading}
            onClick={open}
            type="button"
          >
            {t("Open my customer area")}
          </button>
        </>
      )}
    </PublicCard>
  );
}
