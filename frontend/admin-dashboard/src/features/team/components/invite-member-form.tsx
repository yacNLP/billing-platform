"use client";

import { useState, type FormEvent } from "react";

import { useI18n } from "@/i18n/i18n";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import type { AuthRole } from "@/features/auth/types";
import { useCreateInvitationMutation } from "@/features/team/team-api";
import type { SentInvitation } from "@/features/team/types";

type InviteMemberFormProps = {
  onInvited: (invitation: SentInvitation) => void;
};

export function InviteMemberForm({ onInvited }: InviteMemberFormProps) {
  const { getErrorMessage, t } = useI18n();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AuthRole>("USER");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createInvitation, { isLoading }] = useCreateInvitationMutation();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    try {
      onInvited(await createInvitation({ email, role }).unwrap());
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
      <div className="space-y-2">
        <label
          className="text-sm font-medium text-slate-700"
          htmlFor="invitation-role"
        >
          {t("Role")}
        </label>
        <select
          className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950"
          id="invitation-role"
          onChange={(event) => setRole(event.target.value as AuthRole)}
          value={role}
        >
          <option value="USER">{t("USER · read-only staff")}</option>
          <option value="ADMIN">{t("ADMIN · billing operator")}</option>
        </select>
      </div>
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Invite")}</SubmitButton>
    </form>
  );
}
