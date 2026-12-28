"use client";

import { useEffect, useState } from "react";

import {
  CheckboxField,
  FormError,
  FormField,
  SelectField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  usePreviewNumberingQuery,
  useUpdateNumberingMutation,
} from "@/features/numbering/numbering-api";
import type {
  CurrentNumbering,
  NumberedDocument,
  NumberingChoice,
} from "@/features/numbering/types";
import { useI18n } from "@/i18n/i18n";

type NumberingFormProps = {
  current: CurrentNumbering;
  kind: NumberedDocument;
  onSaved: (message: string) => void;
};

/** Shows the next numbers as they will be, and saves only what it shows. */
export function NumberingForm({ current, kind, onSaved }: NumberingFormProps) {
  const { getErrorMessage, t } = useI18n();
  const isInvoice = kind === "INVOICE";
  const [prefix, setPrefix] = useState(isInvoice ? "FA-" : "AV-");
  const [hasYear, setHasYear] = useState(true);
  const [digits, setDigits] = useState("4");
  const [startNumber, setStartNumber] = useState("1");
  const [reason, setReason] = useState("");
  const choice: NumberingChoice = {
    kind,
    prefix: prefix.trim().toUpperCase(),
    hasYear,
    digits: Number(digits),
    startNumber: Number(startNumber),
  };
  const isPossible =
    choice.prefix !== "" &&
    Number.isInteger(choice.startNumber) &&
    choice.startNumber > 0;
  const asked = useDelayed(JSON.stringify(choice));
  const { currentData, error } = usePreviewNumberingQuery(
    JSON.parse(asked) as NumberingChoice,
    { refetchOnMountOrArgChange: true, skip: !isPossible },
  );
  // Of what is typed now, not of a moment ago.
  const isUpToDate = isPossible && asked === JSON.stringify(choice);
  const preview = isUpToDate && !error ? currentData : undefined;
  const [update, { isLoading }] = useUpdateNumberingMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    if (!preview) {
      throw new Error(t("Wait for the preview of the numbers."));
    }

    await update({
      ...choice,
      confirmation: preview.confirmation,
      reason: preview.needsReason ? reason : undefined,
    }).unwrap();
    return t("Numbering saved. The next documents use it.");
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {current.isUsed ? (
        <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
          {t(
            "The current numbering ends with {number}. A new one starts, with another prefix. This is possible once a year.",
            { number: current.lastNumber ?? "" },
          )}
        </p>
      ) : null}
      <FormField
        autoCapitalize="characters"
        hint={t('Capital letters, digits, "-" or "/", without the year.')}
        label={t("Prefix")}
        maxLength={15}
        onChange={setPrefix}
        required
        value={prefix}
      />
      <CheckboxField
        checked={hasYear}
        hint={t("The numbers then start again at 1 each year.")}
        label={t("Add the year of the document")}
        onChange={setHasYear}
      />
      <SelectField
        label={t("Number of digits")}
        onChange={setDigits}
        options={["3", "4", "5", "6", "7", "8", "9"].map((value) => ({
          label: value,
          value,
        }))}
        value={digits}
      />
      <FormField
        hint={t(
          "1 to begin. To follow another software, the number after its last one.",
        )}
        inputMode="numeric"
        label={t("Next number")}
        min={1}
        onChange={setStartNumber}
        required
        type="number"
        value={startNumber}
      />
      <div
        className="rounded-xl border border-[var(--color-border)] bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700"
        role="status"
      >
        <p className="font-medium">{t("The next numbers")}</p>
        {preview ? (
          <>
            <p className="font-semibold break-words text-slate-950">
              {preview.nextNumbers.join(", ")}…
            </p>
            {preview.nextYearNumber ? (
              <p className="break-words">
                {t("Then, next year: {number}", {
                  number: preview.nextYearNumber,
                })}
              </p>
            ) : null}
          </>
        ) : error && isUpToDate ? (
          <p className="text-red-700">
            {getErrorMessage(error, t("Unable to preview these numbers."))}
          </p>
        ) : (
          <p>…</p>
        )}
      </div>
      {current.isUsed ? (
        <FormField
          label={t("Reason of the change")}
          maxLength={300}
          onChange={setReason}
          required
          value={reason}
        />
      ) : null}
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>
        {t("Use these numbers")}
      </SubmitButton>
    </form>
  );
}

/** The value once the typing stops. */
function useDelayed(value: string): string {
  const [delayed, setDelayed] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDelayed(value), 300);

    return () => clearTimeout(timer);
  }, [value]);

  return delayed;
}
