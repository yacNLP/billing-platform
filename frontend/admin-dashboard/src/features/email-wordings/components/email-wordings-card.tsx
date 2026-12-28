"use client";

import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { SelectField } from "@/components/admin/form-field";
import { useToast } from "@/components/admin/toast-provider";
import { useCan } from "@/features/auth/use-can";
import { EmailWordingForm } from "@/features/email-wordings/components/email-wording-form";
import { useGetEmailWordingsQuery } from "@/features/email-wordings/email-wordings-api";
import { KIND_LABELS } from "@/features/email-wordings/labels";
import type {
  WordingKey,
  WordingLocale,
} from "@/features/email-wordings/types";
import { useI18n } from "@/i18n/i18n";

/** The texts of the emails that the customers receive, and their signature. */
export function EmailWordingsCard() {
  const { locale: ownLocale, t } = useI18n();
  const { showToast } = useToast();
  const canManage = useCan()("settings.manage");
  const [chosenLocale, setLocale] = useState<WordingLocale | null>(null);
  const locale = chosenLocale ?? ownLocale;
  const [edited, setEdited] = useState<WordingKey | null>(null);
  const { data } = useGetEmailWordingsQuery(undefined, { skip: !canManage });

  if (!canManage || !data) {
    return null;
  }

  const wording = data.wordings.find(
    (each) => each.kind === edited?.kind && each.locale === edited.locale,
  );

  return (
    <section
      aria-labelledby="email-wordings"
      className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8"
    >
      <h3
        className="text-xl font-semibold tracking-tight text-slate-950"
        id="email-wordings"
      >
        {t("Emails to the customers")}
      </h3>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
        {t(
          "Write the subject and the text yourself. Each customer receives the emails in their language. The days of the reminders are in the settings above.",
        )}
      </p>
      <div className="mt-5 max-w-xs">
        <SelectField
          label={t("Language of the emails")}
          onChange={setLocale}
          options={[
            { label: "Français", value: "fr" },
            { label: "English", value: "en" },
          ]}
          value={locale}
        />
      </div>
      <ul className="mt-5 divide-y divide-[var(--color-border)] rounded-2xl border border-[var(--color-border)] bg-white">
        {data.wordings
          .filter((each) => each.locale === locale)
          .map(({ isCustom, kind, subject, text }) => (
            <li
              className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
              key={kind}
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-950">
                  {t(KIND_LABELS[kind])}
                </p>
                <p className="mt-1 break-words text-sm text-slate-600">
                  {subject ?? (text || t("No signature"))}
                </p>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  {isCustom ? t("Your text") : t("Default text")}
                </p>
              </div>
              <button
                aria-label={`${t("Edit")} : ${t(KIND_LABELS[kind])}`}
                className="shrink-0 self-start rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                onClick={() => setEdited({ kind, locale })}
                type="button"
              >
                {t("Edit")}
              </button>
            </li>
          ))}
      </ul>

      <AdminDrawer
        description={t(
          "The email adds the invoice, the button to see it online when there is one, and the name of your company.",
        )}
        isOpen={wording !== undefined}
        onClose={() => setEdited(null)}
        title={wording ? t(KIND_LABELS[wording.kind]) : ""}
      >
        {wording ? (
          <EmailWordingForm
            onSaved={(message) => {
              showToast(message);
              setEdited(null);
            }}
            variables={data.variables}
            wording={wording}
          />
        ) : null}
      </AdminDrawer>
    </section>
  );
}
