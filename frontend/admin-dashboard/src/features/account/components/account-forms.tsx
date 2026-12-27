"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  useChangeEmailMutation,
  useChangePasswordMutation,
  useUpdateAccountMutation,
} from "@/features/account/account-api";
import type { Account } from "@/features/account/types";
import type { Locale } from "@/i18n/locale";
import { setSession } from "@/features/auth/auth-slice";
import { buildSessionFromToken } from "@/features/auth/session";
import { useAppDispatch } from "@/store/hooks";

type AccountFormProps = {
  account: Account;
  onSaved: (message: string) => void;
};

export function ProfileForm({ account, onSaved }: AccountFormProps) {
  const { t } = useI18n();
  const [name, setName] = useState(account.name ?? "");
  const [locale, setLocale] = useState<Locale>(account.locale);
  const [updateAccount, { isLoading }] = useUpdateAccountMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await updateAccount({ name, locale }).unwrap();
    return t("Profile updated.");
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        autoComplete="name"
        label={t("Name")}
        maxLength={100}
        onChange={setName}
        required
        value={name}
      />
      <div className="space-y-2">
        <label
          className="text-sm font-medium text-slate-700"
          htmlFor="account-locale"
        >
          {t("Language of the emails you receive")}
        </label>
        <select
          className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950"
          id="account-locale"
          onChange={(event) => setLocale(event.target.value as Locale)}
          value={locale}
        >
          <option value="fr">{t("Français")}</option>
          <option value="en">{t("English")}</option>
        </select>
      </div>
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Save")}</SubmitButton>
    </form>
  );
}

export function PasswordForm({ account, onSaved }: AccountFormProps) {
  const { t } = useI18n();
  const dispatch = useAppDispatch();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changePassword, { isLoading }] = useChangePasswordMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    const { accessToken } = await changePassword({
      currentPassword,
      newPassword,
    }).unwrap();
    const session = buildSessionFromToken(accessToken);

    if (session) {
      dispatch(setSession(session));
    }

    return t("Password changed. Your other sessions are closed.");
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {/* For password managers, which need to know the account. */}
      <input
        autoComplete="username"
        hidden
        readOnly
        type="email"
        value={account.email}
      />
      <FormField
        autoComplete="current-password"
        label={t("Current password")}
        onChange={setCurrentPassword}
        required
        type="password"
        value={currentPassword}
      />
      <FormField
        autoComplete="new-password"
        hint={t("At least 8 characters. Your other sessions will be closed.")}
        label={t("New password")}
        minLength={8}
        onChange={setNewPassword}
        required
        type="password"
        value={newPassword}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Change password")}</SubmitButton>
    </form>
  );
}

export function EmailForm({ account, onSaved }: AccountFormProps) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [changeEmail, { isLoading }] = useChangeEmailMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await changeEmail({ email, currentPassword }).unwrap();
    return t("Open the link sent to {email} to finish.", {
      email: email.trim(),
    });
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        autoComplete="email"
        hint={t(
          "{email} is used until you open the link sent to the new address.",
          { email: account.email },
        )}
        label={t("New email")}
        onChange={setEmail}
        required
        type="email"
        value={email}
      />
      <FormField
        autoComplete="current-password"
        label={t("Current password")}
        onChange={setCurrentPassword}
        required
        type="password"
        value={currentPassword}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Change email")}</SubmitButton>
    </form>
  );
}
