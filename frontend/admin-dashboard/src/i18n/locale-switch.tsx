"use client";

import { useI18n } from "@/i18n/i18n";

/** For the pages before the sign in: then, the account has its language. */
export function LocaleSwitch({
  className = "fixed right-4 top-4",
}: {
  className?: string;
}) {
  const { locale, setLocale } = useI18n();
  const other = locale === "fr" ? "en" : "fr";

  return (
    <button
      className={`${className} rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50`}
      lang={other}
      onClick={() => setLocale(other)}
      type="button"
    >
      {other === "fr" ? "Français" : "English"}
    </button>
  );
}
