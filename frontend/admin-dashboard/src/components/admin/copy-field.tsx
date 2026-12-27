"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";

/** A link to give to someone. */
export function CopyField({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  const [isCopied, setIsCopied] = useState(false);

  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      <input
        aria-label={label}
        className="min-w-0 flex-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm text-slate-950"
        onFocus={(event) => event.target.select()}
        readOnly
        value={value}
      />
      <button
        className="shrink-0 rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setIsCopied(true);
        }}
        type="button"
      >
        {isCopied ? t("Copied") : t("Copy the link")}
      </button>
    </div>
  );
}
