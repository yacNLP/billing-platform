"use client";

import { useId } from "react";

import { useI18n } from "@/i18n/i18n";
import type { ReportCurrency } from "@/features/analytics/types";

/** Nothing to choose with one currency, as almost every company has. */
export function CurrencySelect({
  onChange,
  report,
}: {
  onChange: (currency: string) => void;
  report: ReportCurrency | undefined;
}) {
  const { t } = useI18n();
  const id = useId();

  if (!report || report.currencies.length < 2) {
    return null;
  }

  return (
    <div className="flex items-center gap-2">
      <label className="text-sm font-medium text-slate-700" htmlFor={id}>
        {t("Currency of the amounts")}
      </label>
      <select
        className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm text-slate-950"
        id={id}
        onChange={(event) => onChange(event.target.value)}
        value={report.currency}
      >
        {report.currencies.map((currency) => (
          <option key={currency}>{currency}</option>
        ))}
      </select>
    </div>
  );
}
