"use client";

import { useState, type FormEvent } from "react";

import { useI18n } from "@/i18n/i18n";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { AccessFields } from "@/features/team/components/access-fields";
import { useCreateInvitationMutation } from "@/features/team/team-api";
import type { Access, SentInvitation } from "@/features/team/types";

type InviteMemberFormProps = {
  onInvited: (invitation: SentInvitation) => void;
};

export function InviteMemberForm({ onInvited }: InviteMemberFormProps) {
  const { getErrorMessage, t } = useI18n();
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<Access>({
    role: "USER",
    extraPermissions: [],
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createInvitation, { isLoading }] = useCreateInvitationMutation();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    try {
      onInvited(await createInvitation({ email, ...access }).unwrap());
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, t("Unable to send the invitation.")),
      );
    }
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        autoComplete="off"
        label={t("Email")}
        onChange={setEmail}
        required
        type="email"
        value={email}
      />
      <AccessFields onChange={setAccess} value={access} />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Invite")}</SubmitButton>
    </form>
  );
}
