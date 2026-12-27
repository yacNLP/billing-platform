"use client";

import { useState, type ReactNode } from "react";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { PageHeader } from "@/components/admin/page-header";
import { StatePanel } from "@/components/admin/state-panel";
import { useExport } from "@/features/data-export/use-export";
import { useToast } from "@/components/admin/toast-provider";
import { useGetAccountQuery } from "@/features/account/account-api";
import {
  EmailForm,
  PasswordForm,
  ProfileForm,
} from "@/features/account/components/account-forms";
import { TwoFactorSection } from "@/features/account/components/two-factor-section";
import { roleLabels } from "@/features/auth/permissions";
import { SessionsList } from "@/features/account/components/sessions-list";

const FORMS = {
  profile: { title: "Edit profile" as MessageKey, Form: ProfileForm },
  email: { title: "Change email" as MessageKey, Form: EmailForm },
  password: { title: "Change password" as MessageKey, Form: PasswordForm },
};

export function AccountPanel() {
  const { t } = useI18n();
  const { data: account, isError } = useGetAccountQuery();
  const [openForm, setOpenForm] = useState<keyof typeof FORMS | null>(null);
  const { showToast } = useToast();
  const { isLoading: isExporting, save } = useExport();

  if (!account) {
    return (
      <StatePanel
        eyebrow={t("Workspace")}
        message={isError ? t("Unable to load your account.") : t("Loading...")}
        title={t("My account")}
      />
    );
  }

  const form = openForm ? FORMS[openForm] : null;

  return (
    <main className="space-y-6 pb-8 pt-2">
      <PageHeader
        description={t(
          "Your profile, how you sign in, and where you are signed in.",
        )}
        eyebrow={account.workspace.name}
        title={t("My account")}
      />

      <AccountSection title={t("Profile")}>
        <dl className="divide-y divide-[var(--color-border)]">
          <AccountRow
            action={t("Edit")}
            label={t("Name")}
            onAction={() => setOpenForm("profile")}
            value={account.name ?? t("Not set")}
          />
          <AccountRow
            label={t("Language of the emails you receive")}
            value={account.locale === "fr" ? "Français" : "English"}
          />
          <AccountRow
            label={t("Role")}
            value={t(roleLabels[account.role].name)}
          />
        </dl>
      </AccountSection>

      <AccountSection title={t("Sign in")}>
        <dl className="divide-y divide-[var(--color-border)]">
          <AccountRow
            // The new address could not be verified.
            action={account.areEmailsEnabled ? t("Change email") : undefined}
            label={t("Email")}
            onAction={() => setOpenForm("email")}
            value={account.email}
          />
          <AccountRow
            action={t("Change password")}
            label={t("Password")}
            onAction={() => setOpenForm("password")}
            value="••••••••"
          />
        </dl>
      </AccountSection>

      {account.twoFactor.isAvailable || account.twoFactor.isEnabled ? (
        <AccountSection title={t("Two-factor authentication")}>
          <TwoFactorSection account={account} />
        </AccountSection>
      ) : null}

      <AccountSection title={t("Sessions")}>
        <SessionsList />
      </AccountSection>

      <AccountSection title={t("My data")}>
        <p className="text-sm leading-6 text-slate-600">
          {t(
            "What RevenueOps stores about you: your account, your sessions and your actions.",
          )}
        </p>
        <button
          className="mt-4 rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isExporting}
          onClick={() =>
            save({ path: "/account/personal-data" }, "my-data.json")
          }
          type="button"
        >
          {isExporting ? t("Exporting...") : t("Download my data")}
        </button>
      </AccountSection>

      <AdminDrawer
        isOpen={form !== null}
        onClose={() => setOpenForm(null)}
        title={form ? t(form.title) : ""}
      >
        {form ? (
          <form.Form
            account={account}
            onSaved={(message) => {
              setOpenForm(null);
              showToast(message);
            }}
          />
        ) : null}
      </AdminDrawer>
    </main>
  );
}

function AccountSection({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-white p-4 sm:p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
      <h3 className="mb-4 text-xl font-semibold tracking-tight text-slate-950">
        {title}
      </h3>
      {children}
    </section>
  );
}

type AccountRowProps = {
  action?: string;
  label: string;
  onAction?: () => void;
  value: string;
};

function AccountRow({ action, label, onAction, value }: AccountRowProps) {
  return (
    <div className="grid grid-cols-1 gap-x-4 py-4 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="break-words text-sm font-semibold text-slate-950 sm:row-start-2">
        {value}
      </dd>
      {action ? (
        <dd className="mt-3 sm:row-span-2 sm:mt-0">
          <button
            className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            onClick={onAction}
            type="button"
          >
            {action}
          </button>
        </dd>
      ) : null}
    </div>
  );
}
