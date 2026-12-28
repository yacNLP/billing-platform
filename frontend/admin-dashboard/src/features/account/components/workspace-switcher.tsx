"use client";

import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useToast } from "@/components/admin/toast-provider";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  useCreateWorkspaceMutation,
  useGetMyWorkspacesQuery,
  useOpenWorkspaceMutation,
} from "@/features/account/account-api";
import { roleLabels } from "@/features/auth/permissions";
import { useOpenSession } from "@/features/auth/use-open-session";
import { AcceptTermsField } from "@/features/legal/accept-terms-field";
import { TERMS_VERSION } from "@/features/legal/documents";
import { useI18n } from "@/i18n/i18n";

/** Goes from one company to another, or adds one. */
export function WorkspaceSwitcher() {
  const { t } = useI18n();
  const [drawer, setDrawer] = useState<"list" | "create" | null>(null);

  return (
    <>
      <button
        className="rounded-2xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
        onClick={() => setDrawer("list")}
        type="button"
      >
        {t("My companies")}
      </button>
      <AdminDrawer
        description={
          drawer === "create"
            ? t(
                "It has its own customers, invoices, team and subscription. You are its owner.",
              )
            : undefined
        }
        isOpen={drawer !== null}
        // Another drawer, which warns about what was typed only if it was in it.
        key={drawer}
        onClose={() => setDrawer(null)}
        title={drawer === "create" ? t("Add a company") : t("My companies")}
      >
        {drawer === "create" ? (
          <CreateWorkspaceForm onCreated={() => setDrawer(null)} />
        ) : (
          <WorkspacesList
            onCreate={() => setDrawer("create")}
            onOpened={() => setDrawer(null)}
          />
        )}
      </AdminDrawer>
    </>
  );
}

function WorkspacesList({
  onCreate,
  onOpened,
}: {
  onCreate: () => void;
  onOpened: () => void;
}) {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const openSession = useOpenSession();
  const { data: workspaces, isError } = useGetMyWorkspacesQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [open, { isLoading }] = useOpenWorkspaceMutation();

  async function handleOpen(id: number) {
    try {
      const { accessToken } = await open(id).unwrap();
      onOpened();
      openSession(accessToken);
    } catch (error) {
      showToast(
        getErrorMessage(error, t("Unable to open this company.")),
        "error",
      );
    }
  }

  return (
    <div className="space-y-6">
      {workspaces ? (
        <ul className="divide-y divide-[var(--color-border)]">
          {workspaces.map(({ id, isCurrent, isOwner, name, role }) => (
            <li
              className="flex items-center justify-between gap-4 py-4 first:pt-0"
              key={id}
            >
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-slate-950">
                  {name}
                </p>
                <p className="text-sm text-slate-600">
                  {isOwner ? t("Owner") : t(roleLabels[role].name)}
                </p>
              </div>
              {isCurrent ? (
                <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700">
                  {t("Open now")}
                </span>
              ) : (
                <button
                  aria-label={t("Open {company}", { company: name })}
                  className="shrink-0 rounded-xl bg-slate-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-60"
                  disabled={isLoading}
                  onClick={() => handleOpen(id)}
                  type="button"
                >
                  {t("Open")}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-600">
          {isError ? t("Unable to load your companies.") : t("Loading...")}
        </p>
      )}
      <button
        className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
        onClick={onCreate}
        type="button"
      >
        {t("Add a company")}
      </button>
    </div>
  );
}

function CreateWorkspaceForm({ onCreated }: { onCreated: () => void }) {
  const { t } = useI18n();
  const openSession = useOpenSession();
  const [companyName, setCompanyName] = useState("");
  const [currency, setCurrency] = useState("EUR");
  const [isAccepted, setIsAccepted] = useState(false);
  const [create, { isLoading }] = useCreateWorkspaceMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(
    async () => {
      const { accessToken } = await create({
        companyName: companyName.trim(),
        defaultCurrency: currency.trim().toUpperCase(),
        acceptedTerms: TERMS_VERSION,
      }).unwrap();
      return accessToken;
    },
    (accessToken) => {
      onCreated();
      openSession(accessToken);
    },
  );

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        autoComplete="organization"
        label={t("Company name")}
        minLength={2}
        onChange={setCompanyName}
        required
        value={companyName}
      />
      <FormField
        label={t("Default currency")}
        maxLength={3}
        minLength={3}
        onChange={setCurrency}
        pattern="[A-Za-z]{3}"
        required
        value={currency}
      />
      <AcceptTermsField isAccepted={isAccepted} onChange={setIsAccepted} />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Add the company")}</SubmitButton>
    </form>
  );
}
