"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import { useI18n } from "@/i18n/i18n";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { applyAuthenticatedSession } from "@/features/auth/auth-actions";
import {
  useAcceptInvitationMutation,
  useGetInvitationQuery,
} from "@/features/auth/auth-api";
import { AuthCard } from "@/features/auth/components/auth-card";
import { JoinWithAccount } from "@/features/auth/components/join-with-account";
import { roleLabels } from "@/features/auth/permissions";
import { buildSessionFromToken } from "@/features/auth/session";
import { useAppDispatch } from "@/store/hooks";

export function AcceptInvitation() {
  const { getErrorMessage, locale, t } = useI18n();
  const token = useSearchParams().get("token") ?? "";
  const dispatch = useAppDispatch();
  const router = useRouter();
  const [isAccepted, setIsAccepted] = useState(false);
  const { data, error, isLoading } = useGetInvitationQuery(token, {
    // Once accepted, the link no longer works.
    skip: isAccepted,
  });
  const [accept, { isLoading: isAccepting }] = useAcceptInvitationMutation();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    try {
      const { accessToken } = await accept({
        token,
        name,
        password,
        locale,
      }).unwrap();
      const session = buildSessionFromToken(accessToken);

      if (session) {
        setIsAccepted(true);
        applyAuthenticatedSession(dispatch, session);
        router.replace("/dashboard");
      }
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, t("Unable to accept the invitation.")),
      );
    }
  }

  if (isLoading || isAccepted) {
    return (
      <AuthCard description={t("Loading...")} title={t("Your invitation")}>
        {null}
      </AuthCard>
    );
  }

  if (error || !data) {
    return (
      <AuthCard
        description={t(
          "Ask the person who invited you to send the invitation again.",
        )}
        title={t("Invitation unavailable")}
      >
        <FormError
          message={getErrorMessage(error, t("Unable to load the invitation."))}
        />
      </AuthCard>
    );
  }

  if (data.hasAccount) {
    return (
      <JoinWithAccount
        invitation={data}
        onJoined={() => setIsAccepted(true)}
        token={token}
      />
    );
  }

  return (
    <AuthCard
      description={t(roleLabels[data.role].description)}
      title={t("Join {companyName}", { companyName: data.companyName })}
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        <FormField
          autoComplete="username"
          label={t("Email")}
          onChange={() => undefined}
          readOnly
          type="email"
          value={data.email}
        />
        <FormField
          autoComplete="name"
          label={t("Your name")}
          maxLength={100}
          onChange={setName}
          required
          value={name}
        />
        <FormField
          autoComplete="new-password"
          hint={t("At least 8 characters.")}
          label={t("Password")}
          minLength={8}
          onChange={setPassword}
          required
          type="password"
          value={password}
        />
        <FormError message={errorMessage} />
        <SubmitButton isLoading={isAccepting}>
          {t("Join the workspace")}
        </SubmitButton>
      </form>
    </AuthCard>
  );
}
