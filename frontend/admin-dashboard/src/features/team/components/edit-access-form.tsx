"use client";

import { useState } from "react";

import { FormError, SubmitButton } from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { AccessFields } from "@/features/team/components/access-fields";
import { useUpdateTeamMemberRoleMutation } from "@/features/team/team-api";
import type { Access, TeamMember } from "@/features/team/types";
import { useI18n } from "@/i18n/i18n";

type EditAccessFormProps = {
  member: TeamMember;
  onSaved: (message: string) => void;
};

export function EditAccessForm({ member, onSaved }: EditAccessFormProps) {
  const { t } = useI18n();
  const [access, setAccess] = useState<Access>({
    role: member.role,
    extraPermissions: member.extraPermissions,
  });
  const [update, { isLoading }] = useUpdateTeamMemberRoleMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await update({ id: member.id, ...access }).unwrap();
    return t("Access updated.");
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="break-words text-sm font-semibold text-slate-950">
        {member.name ?? member.email}
      </p>
      <AccessFields onChange={setAccess} value={access} />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Save")}</SubmitButton>
    </form>
  );
}
