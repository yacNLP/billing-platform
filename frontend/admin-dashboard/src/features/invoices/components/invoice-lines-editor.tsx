"use client";

import { useI18n } from "@/i18n/i18n";
import { FormField } from "@/components/admin/form-field";
import { Total } from "@/features/invoices/components/invoice-lines";
import type { NewInvoiceLine } from "@/features/invoices/types";
import { toMinorUnits } from "@/lib/money";
import { formatVatRate, getTotals, toVatRate } from "@/lib/vat";

export type LineDraft = {
  key: number;
  description: string;
  quantity: string;
  unitAmount: string;
  /** Taken off the whole line. Empty: none. */
  discount: string;
  /** In percent. */
  vatRate: string;
};

/** "TYPED": each line has its rate. "ZERO": billed without VAT. */
export type VatMode = "TYPED" | "ZERO" | "NONE";

/** Null when a field is missing or wrong. */
export function toInvoiceLine(
  draft: LineDraft,
  currency: string,
  vatMode: VatMode,
): NewInvoiceLine | null {
  const description = draft.description.trim();
  const quantity = /^\d+$/.test(draft.quantity.trim())
    ? Number(draft.quantity)
    : 0;
  const unitAmount = toMinorUnits(draft.unitAmount, currency);
  const vatRate = vatMode === "TYPED" ? toVatRate(draft.vatRate) : undefined;

  const discountAmount = draft.discount.trim()
    ? toMinorUnits(draft.discount, currency)
    : 0;

  return description &&
    quantity > 0 &&
    unitAmount !== null &&
    discountAmount !== null &&
    discountAmount < quantity * unitAmount &&
    vatRate !== null
    ? { description, quantity, unitAmount, discountAmount, vatRate }
    : null;
}

type InvoiceLinesEditorProps = {
  currency: string;
  lines: LineDraft[];
  onChange: (lines: LineDraft[]) => void;
  vatMode: VatMode;
};

export function InvoiceLinesEditor({
  currency,
  lines,
  onChange,
  vatMode,
}: InvoiceLinesEditorProps) {
  const { formatMoney, t } = useI18n();
  const totals = getTotals(
    lines.flatMap((draft) => {
      const line = toInvoiceLine(
        // The total does not wait for the description.
        { ...draft, description: draft.description || "-" },
        currency,
        vatMode,
      );

      return line
        ? [
            {
              amount:
                line.quantity * line.unitAmount - (line.discountAmount ?? 0),
              vatRate: vatMode === "NONE" ? null : (line.vatRate ?? 0),
            },
          ]
        : [];
    }),
  );

  function update(key: number, change: Partial<LineDraft>) {
    onChange(
      lines.map((line) => (line.key === key ? { ...line, ...change } : line)),
    );
  }

  return (
    <div className="space-y-4">
      {lines.map((line, index) => (
        <fieldset
          className="space-y-4 rounded-[1.25rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          key={line.key}
        >
          <legend className="sr-only">
            {t("Line {index}", { index: index + 1 })}
          </legend>
          <FormField
            label={t("Description of line {index} *", { index: index + 1 })}
            maxLength={500}
            onChange={(description) => update(line.key, { description })}
            required
            value={line.description}
          />
          <div
            className={`grid gap-4 ${vatMode === "TYPED" ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}
          >
            <FormField
              inputMode="numeric"
              label={t("Quantity *")}
              onChange={(quantity) => update(line.key, { quantity })}
              required
              value={line.quantity}
            />
            <FormField
              inputMode="decimal"
              label={
                vatMode === "NONE"
                  ? t("Unit price *")
                  : t("Unit price excl. VAT *")
              }
              onChange={(unitAmount) => update(line.key, { unitAmount })}
              required
              value={line.unitAmount}
            />
            <FormField
              inputMode="decimal"
              label={t("Discount on the line")}
              onChange={(discount) => update(line.key, { discount })}
              value={line.discount}
            />
            {vatMode === "TYPED" ? (
              <FormField
                inputMode="decimal"
                label={t("VAT rate (%) *")}
                onChange={(vatRate) => update(line.key, { vatRate })}
                required
                value={line.vatRate}
              />
            ) : null}
          </div>
          {lines.length > 1 ? (
            <button
              aria-label={t("Remove line {index}", { index: index + 1 })}
              className="text-sm font-medium text-red-700 hover:underline"
              onClick={() =>
                onChange(lines.filter(({ key }) => key !== line.key))
              }
              type="button"
            >
              {t("Remove")}
            </button>
          ) : null}
        </fieldset>
      ))}

      <button
        className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50"
        onClick={() =>
          onChange([
            ...lines,
            {
              key: Math.max(...lines.map(({ key }) => key)) + 1,
              description: "",
              quantity: "1",
              unitAmount: "",
              discount: "",
              vatRate: lines[0].vatRate,
            },
          ])
        }
        type="button"
      >
        {t("Add a line")}
      </button>

      <dl
        aria-label={t("Totals")}
        className="space-y-2 rounded-xl border border-[var(--color-border)] px-4 py-3 text-sm"
      >
        {vatMode === "NONE" ? null : (
          <>
            <Total
              label={t("Total excl. VAT")}
              value={formatMoney(totals.amountExclTax, currency)}
            />
            {totals.groups.map(({ tax, vatRate }) => (
              <Total
                key={vatRate}
                label={t("VAT {vatRate}", { vatRate: formatVatRate(vatRate) })}
                value={formatMoney(tax, currency)}
              />
            ))}
          </>
        )}
        <Total
          isStrong
          label={vatMode === "NONE" ? t("Total") : t("Total incl. VAT")}
          value={formatMoney(totals.amount, currency)}
        />
      </dl>
    </div>
  );
}
