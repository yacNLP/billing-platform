"use client";

import { useState } from "react";

import { CheckboxField } from "@/components/admin/form-field";
import { useI18n } from "@/i18n/i18n";

const secondaryClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50";

type RecoveryCodesProps = {
  codes: string[];
  onKept: () => void;
};

/** Shown once: the server only keeps a hash of them. */
export function RecoveryCodes({ codes, onKept }: RecoveryCodesProps) {
  const { t } = useI18n();
  const [isKept, setIsKept] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const text = codes.join("\n");

  return (
    <div className="space-y-5">
      <p className="text-sm leading-6 text-slate-700">
        {t(
          "Without your phone, one of these codes signs you in. Each one works once. Keep them in a safe place: they will not be shown again.",
        )}
      </p>
      <ul
        aria-label={t("Recovery codes")}
        className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 font-mono text-sm text-slate-950 sm:grid-cols-2"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <button
          className={secondaryClassName}
          onClick={() =>
            navigator.clipboard
              .writeText(text)
              .then(() => setIsCopied(true))
              // Refused by some browsers: the codes can still be selected.
              .catch(() => undefined)
          }
          type="button"
        >
          {isCopied ? t("Copied") : t("Copy the codes")}
        </button>
        <a
          className={secondaryClassName}
          download="revenueops-recovery-codes.txt"
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(`${text}\n`)}`}
        >
          {t("Download the codes")}
        </a>
      </div>
      <CheckboxField
        checked={isKept}
        label={t("I kept these codes in a safe place")}
        onChange={setIsKept}
      />
      <button
        className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={!isKept}
        onClick={onKept}
        type="button"
      >
        {t("Done")}
      </button>
    </div>
  );
}
