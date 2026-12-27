"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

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
import { buildSessionFromToken } from "@/features/auth/session";
import { getErrorMessage } from "@/lib/api-error";
import { useAppDispatch } from "@/store/hooks";

export function AcceptInvitation() {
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
      const { accessToken } = await accept({ token, name, password }).unwrap();
      const session = buildSessionFromToken(accessToken);

      if (session) {
        setIsAccepted(true);
        applyAuthenticatedSession(dispatch, session);
        router.replace("/dashboard");
      }
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, "Unable to accept the invitation."),
      );
    }
  }

  if (isLoading || isAccepted) {
    return (
      <AuthCard description="Loading..." title="Your invitation">
        {null}
      </AuthCard>
    );
  }

  if (error || !data) {
    return (
      <AuthCard
        description="Ask the person who invited you to send the invitation again."
        title="Invitation unavailable"
      >
        <FormError
          message={getErrorMessage(error, "Unable to load the invitation.")}
        />
      </AuthCard>
    );
  }

  return (
    <AuthCard
      description={
        data.role === "ADMIN"
          ? "You are invited as an administrator."
          : "You are invited with read-only access."
      }
      title={`Join ${data.companyName}`}
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        <FormField
          autoComplete="username"
          label="Email"
          onChange={() => undefined}
          readOnly
          type="email"
          value={data.email}
        />
        <FormField
          autoComplete="name"
          label="Your name"
          maxLength={100}
          onChange={setName}
          required
          value={name}
        />
        <FormField
          autoComplete="new-password"
          hint="At least 8 characters."
          label="Password"
          minLength={8}
          onChange={setPassword}
          required
          type="password"
          value={password}
        />
        <FormError message={errorMessage} />
        <SubmitButton isLoading={isAccepting}>Join the workspace</SubmitButton>
      </form>
    </AuthCard>
  );
}
