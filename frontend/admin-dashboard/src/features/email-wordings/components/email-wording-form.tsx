"use client";

import { useId, useRef, useState } from "react";

import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  usePreviewEmailWordingMutation,
  useResetEmailWordingMutation,
  useSaveEmailWordingMutation,
} from "@/features/email-wordings/email-wordings-api";
import { variableLabel } from "@/features/email-wordings/labels";
import type { EmailWording } from "@/features/email-wordings/types";
import { useI18n } from "@/i18n/i18n";

const buttonClass =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60";

type EmailWordingFormProps = {
  onSaved: (message: string) => void;
  variables: string[];
  wording: EmailWording;
};

export function EmailWordingForm({
  onSaved,
  variables,
  wording,
}: EmailWordingFormProps) {
  const { getErrorMessage, t } = useI18n();
  const { isCustom, kind, locale } = wording;
  const isSignature = kind === "signature";
  const textId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [subject, setSubject] = useState(wording.subject ?? "");
  const [text, setText] = useState(wording.text);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [save, { isLoading: isSaving }] = useSaveEmailWordingMutation();
  const [reset, { isLoading: isResetting }] = useResetEmailWordingMutation();
  const [showPreview, { data: preview, isLoading: isPreviewing }] =
    usePreviewEmailWordingMutation();
  const typed = { kind, locale, subject: isSignature ? null : subject, text };
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await save(typed).unwrap();
    return t("Text saved. The next emails use it.");
  }, onSaved);

  /** Runs what the API can refuse, and says why. */
  async function attempt(action: () => Promise<void>) {
    setPreviewError(null);

    try {
      await action();
    } catch (error) {
      setPreviewError(getErrorMessage(error, t("Unable to save. Try again.")));
    }
  }

  function insert(name: string) {
    const field = textRef.current;
    const start = field?.selectionStart ?? text.length;
    const end = field?.selectionEnd ?? text.length;
    setText(`${text.slice(0, start)}{{${name}}}${text.slice(end)}`);
    field?.focus();
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {isSignature ? null : (
        <FormField
          label={t("Subject")}
          lang={locale}
          maxLength={150}
          onChange={setSubject}
          required
          value={subject}
        />
      )}
      <div className="space-y-2">
        <label className="text-sm font-medium text-slate-700" htmlFor={textId}>
          {t("Text")}
        </label>
        <textarea
          aria-describedby={`${textId}-hint`}
          className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm leading-6 text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
          id={textId}
          lang={locale}
          maxLength={isSignature ? 500 : 3000}
          onChange={(event) => setText(event.target.value)}
          ref={textRef}
          required={!isSignature}
          rows={isSignature ? 4 : 12}
          value={text}
        />
        <p className="text-xs leading-5 text-slate-600" id={`${textId}-hint`}>
          {t(
            "Plain text, without links: the email adds the one of the invoice itself.",
          )}
        </p>
      </div>
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-slate-700">
          {t("Insert a value, replaced in each email")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {variables.map((name) => (
            <button
              className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 transition hover:bg-slate-50"
              key={name}
              onClick={() => insert(name)}
              title={`{{${name}}}`}
              type="button"
            >
              {t(variableLabel(name))}
            </button>
          ))}
        </div>
      </fieldset>

      <FormError message={errorMessage ?? previewError} />
      <div className="flex flex-wrap gap-3">
        <SubmitButton isLoading={isSaving}>{t("Save the text")}</SubmitButton>
        <button
          className={buttonClass}
          disabled={isPreviewing}
          onClick={() =>
            void attempt(async () => {
              await showPreview(typed).unwrap();
            })
          }
          type="button"
        >
          {t("Preview")}
        </button>
        {isCustom ? (
          <button
            className={buttonClass}
            disabled={isResetting}
            onClick={() =>
              void attempt(async () => {
                await reset({ kind, locale }).unwrap();
                onSaved(t("The default text is back."));
              })
            }
            type="button"
          >
            {t("Go back to the default text")}
          </button>
        ) : null}
      </div>

      {preview ? (
        <section aria-label={t("Preview")} className="space-y-3">
          <p className="text-sm leading-6 text-slate-600">
            {t("Example with made-up values. Nothing is sent.")}
          </p>
          <p className="break-words text-sm font-semibold text-slate-950">
            {preview.subject}
          </p>
          {/* No script, no form and no way out: what the customer will read. */}
          <iframe
            className="h-[32rem] w-full rounded-2xl border border-[var(--color-border)] bg-white"
            sandbox=""
            srcDoc={preview.html}
            title={t("Email")}
          />
          <details className="text-sm text-slate-600">
            <summary className="cursor-pointer font-medium">
              {t("Version without layout")}
            </summary>
            <p className="mt-2 whitespace-pre-wrap break-words">
              {preview.text}
            </p>
          </details>
        </section>
      ) : null}
    </form>
  );
}
