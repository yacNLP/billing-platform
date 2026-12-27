"use client";

import { useState } from "react";

import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { useTransferOwnershipMutation } from "@/features/team/team-api";
import type { TeamMember } from "@/features/team/types";
import { useI18n } from "@/i18n/i18n";

export function TransferOwnershipForm({
  member,
  onTransferred,
}: {
  member: TeamMember;
  onTransferred: (message: string) => void;
}) {
  const { t } = useI18n();
  const [currentPassword, setCurrentPassword] = useState("");
  const [transfer, { isLoading }] = useTransferOwnershipMutation();
  const name = member.name ?? member.email;
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await transfer({ id: member.id, currentPassword }).unwrap();
    return t("{name} is now the owner.", { name });
  }, onTransferred);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-600">
        {t(
          "{name} will pay for RevenueOps, and be the only person who can close the workspace. You stay an admin. Only the new owner can undo it.",
          { name },
        )}
      </p>
      <FormField
        autoComplete="current-password"
        label={t("Your password")}
        onChange={setCurrentPassword}
        required
        type="password"
        value={currentPassword}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>
        {t("Transfer the ownership")}
      </SubmitButton>
    </form>
  );
}
