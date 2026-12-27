"use client";

import { CheckboxField, SelectField } from "@/components/admin/form-field";
import {
  AUTH_ROLES,
  grantablePermissions,
  roleLabels,
} from "@/features/auth/permissions";
import type { Access } from "@/features/team/types";
import { useI18n } from "@/i18n/i18n";

type AccessFieldsProps = {
  onChange: (access: Access) => void;
  value: Access;
};

/** What somebody can do: a role, and a few rights more. */
export function AccessFields({ onChange, value }: AccessFieldsProps) {
  const { t } = useI18n();
  const { extraPermissions, role } = value;
  const grantable = getGrantable(role);

  return (
    <>
      <SelectField
        hint={t(roleLabels[role].description)}
        label={t("Role")}
        onChange={(next) => {
          const kept = getGrantable(next);

          onChange({
            role: next,
            // Without what the new role already has.
            extraPermissions: extraPermissions.filter((permission) =>
              kept.some((each) => each.permission === permission),
            ),
          });
        }}
        options={AUTH_ROLES.map((each) => ({
          label: t(roleLabels[each].name),
          value: each,
        }))}
        value={role}
      />
      {grantable.length > 0 ? (
        <fieldset className="space-y-3">
          <legend className="mb-3 text-sm font-medium text-slate-700">
            {t("Also allow")}
          </legend>
          {grantable.map(({ label, permission }) => (
            <CheckboxField
              checked={extraPermissions.includes(permission)}
              key={permission}
              label={t(label)}
              onChange={(isAllowed) =>
                onChange({
                  role,
                  extraPermissions: isAllowed
                    ? [...extraPermissions, permission]
                    : extraPermissions.filter((each) => each !== permission),
                })
              }
            />
          ))}
        </fieldset>
      ) : null}
    </>
  );
}

function getGrantable(role: Access["role"]) {
  return role === "ADMIN"
    ? []
    : grantablePermissions.filter(({ roles }) => !roles.includes(role));
}
