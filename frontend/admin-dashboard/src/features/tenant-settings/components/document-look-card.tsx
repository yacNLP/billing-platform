"use client";

import { useEffect, useId, useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { FormError, SubmitButton } from "@/components/admin/form-field";
import { useToast } from "@/components/admin/toast-provider";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { useCan } from "@/features/auth/use-can";
import {
  type DocumentLook,
  type DocumentLookTexts,
  useGetDocumentLookQuery,
  usePreviewDocumentMutation,
  useReadLogoMutation,
  useRemoveLogoMutation,
  useReplaceLogoMutation,
  useUpdateDocumentLookMutation,
} from "@/features/tenant-settings/document-look-api";
import { useI18n } from "@/i18n/i18n";
import type { MessageKey } from "@/i18n/create-i18n";
import { saveFile } from "@/store/api/file-response";

const BLACK = "#0f172a";
/** Sober, and all readable on white paper. */
const COLORS: { label: MessageKey; value: string }[] = [
  { label: "Black", value: BLACK },
  { label: "Blue", value: "#1d4ed8" },
  { label: "Teal", value: "#0f766e" },
  { label: "Green", value: "#166534" },
  { label: "Purple", value: "#6b21a8" },
  { label: "Burgundy", value: "#9f1239" },
];
const buttonClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

export function DocumentLookCard() {
  const { t } = useI18n();
  const canEdit = useCan()("settings.manage");
  const [isOpen, setIsOpen] = useState(false);
  const { data: look } = useGetDocumentLookQuery();

  if (!look) {
    return null;
  }

  const color = look.accentColor ?? BLACK;
  const preset = COLORS.find(({ value }) => value === color);

  return (
    <section
      aria-labelledby="document-look"
      className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8"
    >
      <h3
        className="text-xl font-semibold tracking-tight text-slate-950"
        id="document-look"
      >
        {t("Look of the invoices")}
      </h3>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
        {t(
          "The logo, the color and the texts of your next invoices and credit notes. Those already issued never change.",
        )}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-5">
        <LogoPicture logo={look.logo} />
        <p className="flex items-center gap-2 text-sm text-slate-700">
          <span
            aria-hidden="true"
            className="size-5 rounded-full border border-slate-300"
            style={{ backgroundColor: color }}
          />
          {preset ? t(preset.label) : color}
        </p>
        {canEdit ? (
          <button
            className={buttonClassName}
            onClick={() => setIsOpen(true)}
            type="button"
          >
            {t("Customize the invoices")}
          </button>
        ) : null}
      </div>

      <AdminDrawer
        description={t(
          "The mandatory mentions are always printed, whatever you write here.",
        )}
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={t("Customize the invoices")}
      >
        <div className="space-y-8">
          <LogoField logo={look.logo} />
          <LookForm look={look} onSaved={() => setIsOpen(false)} />
        </div>
      </AdminDrawer>
    </section>
  );
}

/** The API only gives it to a signed-in member: an image has no such header. */
function LogoPicture({ logo }: Pick<DocumentLook, "logo">) {
  const { t } = useI18n();
  const [readLogo] = useReadLogoMutation();
  const [picture, setPicture] = useState<{ sha256: string; url: string }>();
  const sha256 = logo?.sha256;

  useEffect(() => {
    if (!sha256) {
      return;
    }

    let url: string | undefined;
    let isGone = false;
    readLogo()
      .unwrap()
      .then((file) => {
        url = file.url;

        if (isGone) {
          URL.revokeObjectURL(url);
        } else {
          setPicture({ sha256, url });
        }
      })
      .catch(() => undefined);

    return () => {
      isGone = true;

      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [readLogo, sha256]);

  if (!logo) {
    return <p className="text-sm text-slate-600">{t("No logo")}</p>;
  }

  return (
    <div className="flex h-20 w-44 items-center justify-center rounded-xl border border-[var(--color-border)] bg-white p-2">
      {picture?.sha256 === sha256 ? (
        // eslint-disable-next-line @next/next/no-img-element -- a file of this browser
        <img
          alt={t("Logo of the company")}
          className="max-h-full max-w-full"
          src={picture?.url}
        />
      ) : null}
    </div>
  );
}

function LogoField({ logo }: Pick<DocumentLook, "logo">) {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const id = useId();
  const [replaceLogo, { isLoading: isSending }] = useReplaceLogoMutation();
  const [removeLogo, { isLoading: isRemoving }] = useRemoveLogoMutation();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, message: string) {
    setErrorMessage(null);

    try {
      await action();
      showToast(message);
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Unable to save. Try again.")));
    }
  }

  return (
    <div className="space-y-3">
      <label className="text-sm font-medium text-slate-700" htmlFor={id}>
        {t("Logo")}
      </label>
      <LogoPicture logo={logo} />
      <input
        accept="image/png,image/jpeg"
        aria-describedby={`${id}-hint`}
        className="block w-full text-sm text-slate-700 file:mr-4 file:rounded-xl file:border file:border-solid file:border-[var(--color-border)] file:bg-white file:px-4 file:py-3 file:text-sm file:font-medium file:text-slate-700"
        disabled={isSending || isRemoving}
        id={id}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file can be chosen again after an error.
          event.target.value = "";

          if (file) {
            void run(() => replaceLogo(file).unwrap(), t("Logo saved."));
          }
        }}
        type="file"
      />
      <p className="text-xs leading-5 text-slate-600" id={`${id}-hint`}>
        {t(
          "PNG or JPEG, up to 512 KB and 2000 pixels a side. Saved at once, for the next invoices.",
        )}
      </p>
      <FormError message={errorMessage} />
      {logo ? (
        <button
          className={buttonClassName}
          disabled={isSending || isRemoving}
          onClick={() => run(() => removeLogo().unwrap(), t("Logo removed."))}
          type="button"
        >
          {t("Remove the logo")}
        </button>
      ) : null}
    </div>
  );
}

function LookForm({
  look,
  onSaved,
}: {
  look: DocumentLook;
  onSaved: () => void;
}) {
  const { getErrorMessage, locale, t } = useI18n();
  const { showToast } = useToast();
  const [color, setColor] = useState(look.accentColor ?? BLACK);
  const [paymentTerms, setPaymentTerms] = useState(look.paymentTermsText ?? "");
  const [note, setNote] = useState(look.documentNote ?? "");
  const [update, { isLoading }] = useUpdateDocumentLookMutation();
  const [preview, { isLoading: isPreviewing }] = usePreviewDocumentMutation();
  const texts: DocumentLookTexts = {
    accentColor: color === BLACK ? null : color,
    paymentTermsText: paymentTerms.trim() || null,
    documentNote: note.trim() || null,
  };
  const { errorMessage, handleSubmit } = useFormSubmit(
    async () => {
      await update(texts).unwrap();
      return t("Look of the invoices saved.");
    },
    (message) => {
      showToast(message);
      onSaved();
    },
  );

  async function openPreview() {
    // Opened by the click itself, or the browser would block it.
    const tab = window.open("", "_blank");

    try {
      const file = await preview({ ...texts, locale }).unwrap();

      if (tab) {
        tab.location.href = file.url;
      } else {
        saveFile(file, "preview.pdf");
      }
    } catch (error) {
      tab?.close();
      showToast(
        getErrorMessage(error, t("Unable to show the preview. Try again.")),
        "error",
      );
    }
  }

  return (
    <form className="space-y-6" onSubmit={handleSubmit}>
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-slate-700">
          {t("Color of the titles")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {COLORS.map(({ label, value }) => (
            <label
              className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700 has-checked:border-slate-950 has-focus-visible:outline-2"
              key={value}
            >
              <input
                checked={color === value}
                className="sr-only"
                name="color"
                onChange={() => setColor(value)}
                type="radio"
              />
              <span
                aria-hidden="true"
                className="size-4 rounded-full"
                style={{ backgroundColor: value }}
              />
              {t(label)}
            </label>
          ))}
          <label className="flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-700">
            <input
              className="size-6 cursor-pointer"
              onChange={(event) => setColor(event.target.value)}
              type="color"
              value={color}
            />
            {t("Another color")}
          </label>
        </div>
      </fieldset>
      <TextArea
        hint={t(
          "For example a deposit on order. Printed before the late payment terms.",
        )}
        label={t("Payment conditions")}
        maxLength={500}
        onChange={setPaymentTerms}
        value={paymentTerms}
      />
      <TextArea
        hint={t(
          "For example an insurance or an approval of your profession. Also printed on the credit notes.",
        )}
        label={t("Additional mentions")}
        maxLength={1000}
        onChange={setNote}
        value={note}
      />
      <p className="text-sm leading-6 text-slate-600">
        {t(
          "The footer, the bank details and the late payment terms are in the settings of the company.",
        )}
      </p>
      <FormError message={errorMessage} />
      <div className="flex flex-wrap gap-3">
        <SubmitButton isLoading={isLoading}>{t("Save")}</SubmitButton>
        <button
          className={buttonClassName}
          disabled={isPreviewing}
          onClick={openPreview}
          type="button"
        >
          {isPreviewing ? t("Preparing...") : t("Preview an invoice")}
        </button>
      </div>
    </form>
  );
}

function TextArea({
  hint,
  label,
  maxLength,
  onChange,
  value,
}: {
  hint: string;
  label: string;
  maxLength: number;
  onChange: (value: string) => void;
  value: string;
}) {
  const id = useId();

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <textarea
        aria-describedby={`${id}-hint`}
        className="min-h-24 w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
        id={id}
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      />
      <p className="text-xs leading-5 text-slate-600" id={`${id}-hint`}>
        {hint}
      </p>
    </div>
  );
}
