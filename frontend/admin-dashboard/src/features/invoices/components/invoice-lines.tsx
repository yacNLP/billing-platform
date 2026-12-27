"use client";

import { useI18n } from "@/i18n/i18n";
import type { InvoiceDetails } from "@/features/invoices/types";
import { formatVatRate, getTotals } from "@/lib/vat";

export function InvoiceLines({ invoice }: { invoice: InvoiceDetails }) {
  const { formatMoney, t } = useI18n();
  const { currency, lines } = invoice;
  const hasVat = invoice.amountTax !== null;
  const { groups } = getTotals(lines);

  if (lines.length === 0) {
    return null;
  }

  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <h3 className="text-xl font-semibold tracking-tight text-slate-950">
        {t("Lines")}
      </h3>
      <div className="mt-5 overflow-x-auto rounded-[1.25rem] border border-[var(--color-border)] bg-white">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-600">
            <tr className="border-b border-[var(--color-border)]">
              <th className="px-4 py-3 font-medium" scope="col">
                {t("Description")}
              </th>
              <th className="px-4 py-3 text-right font-medium" scope="col">
                {t("Quantity")}
              </th>
              <th className="px-4 py-3 text-right font-medium" scope="col">
                {t("Unit price")}
              </th>
              {hasVat ? (
                <th className="px-4 py-3 text-right font-medium" scope="col">
                  {t("VAT")}
                </th>
              ) : null}
              <th className="px-4 py-3 text-right font-medium" scope="col">
                {hasVat ? t("Excl. VAT") : t("Amount")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {lines.map((line) => (
              <tr key={line.id}>
                <td className="px-4 py-3 text-slate-950">
                  {line.description}
                  {line.discountAmount > 0 ? (
                    <span className="block text-slate-600">
                      {t("Discount: −{amount}", {
                        amount: formatMoney(line.discountAmount, currency),
                      })}
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-right">{line.quantity}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  {formatMoney(line.unitAmount, currency)}
                </td>
                {hasVat ? (
                  <td className="px-4 py-3 text-right">
                    {formatVatRate(line.vatRate ?? 0)}
                  </td>
                ) : null}
                <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-950">
                  {formatMoney(line.amount, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="ml-auto mt-4 max-w-sm space-y-2 text-sm">
        {hasVat ? (
          <>
            <Total
              label={t("Total excl. VAT")}
              value={formatMoney(invoice.amountExclTax ?? 0, currency)}
            />
            {groups.map(({ vatRate, tax }) => (
              <Total
                key={vatRate}
                label={t("VAT {vatRate}", { vatRate: formatVatRate(vatRate) })}
                value={formatMoney(tax, currency)}
              />
            ))}
          </>
        ) : null}
        <Total
          isStrong
          label={hasVat ? t("Total incl. VAT") : t("Total")}
          value={formatMoney(invoice.amountDue, currency)}
        />
      </dl>
    </section>
  );
}

export function Total({
  isStrong = false,
  label,
  value,
}: {
  isStrong?: boolean;
  label: string;
  value: string;
}) {
  return (
    <div
      className={`flex justify-between gap-4 ${isStrong ? "text-base font-semibold text-slate-950" : "text-slate-600"}`}
    >
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
