"use client";

import { useState } from "react";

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
import type { Account, Locale } from "@/features/account/types";
import { setSession } from "@/features/auth/auth-slice";
import { buildSessionFromToken } from "@/features/auth/session";
import { useAppDispatch } from "@/store/hooks";

type AccountFormProps = {
  account: Account;
  onSaved: (message: string) => void;
};

export function ProfileForm({ account, onSaved }: AccountFormProps) {
  const [name, setName] = useState(account.name ?? "");
  const [locale, setLocale] = useState<Locale>(account.locale);
  const [updateAccount, { isLoading }] = useUpdateAccountMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await updateAccount({ name, locale }).unwrap();
    return "Profile updated.";
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        autoComplete="name"
        label="Name"
        maxLength={100}
        onChange={setName}
        required
        value={name}
      />
      <div className="space-y-2">
        <label className="text-sm font-medium text-slate-700" htmlFor="account-locale">
          Language of the emails you receive
        </label>
        <select
          className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950"
          id="account-locale"
          onChange={(event) => setLocale(event.target.value as Locale)}
          value={locale}
        >
          <option value="fr">Français</option>
          <option value="en">English</option>
        </select>
      </div>
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>Save</SubmitButton>
    </form>
  );
}

export function PasswordForm({ account, onSaved }: AccountFormProps) {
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

    return "Password changed. Your other sessions are closed.";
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
        label="Current password"
        onChange={setCurrentPassword}
        required
        type="password"
        value={currentPassword}
      />
      <FormField
        autoComplete="new-password"
        hint="At least 8 characters. Your other sessions will be closed."
        label="New password"
        minLength={8}
        onChange={setNewPassword}
        required
        type="password"
        value={newPassword}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>Change password</SubmitButton>
    </form>
  );
}

export function EmailForm({ account, onSaved }: AccountFormProps) {
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [changeEmail, { isLoading }] = useChangeEmailMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await changeEmail({ email, currentPassword }).unwrap();
    return `Open the link sent to ${email.trim()} to finish.`;
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        autoComplete="email"
        hint={`${account.email} is used until you open the link sent to the new address.`}
        label="New email"
        onChange={setEmail}
        required
        type="email"
        value={email}
      />
      <FormField
        autoComplete="current-password"
        label="Current password"
        onChange={setCurrentPassword}
        required
        type="password"
        value={currentPassword}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>Change email</SubmitButton>
    </form>
  );
}
