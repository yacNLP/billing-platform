"use client";

import { EInvoiceDocument } from "@/features/e-invoicing/components/e-invoice-document";
import type { InvoiceDetails } from "@/features/invoices/types";
import { useI18n } from "@/i18n/i18n";

/** An invoice and its credit notes, for the approved platform. */
export function EInvoiceSection({
  canMutateBilling,
  invoice,
}: {
  canMutateBilling: boolean;
  invoice: InvoiceDetails;
}) {
  const { t } = useI18n();

  return (
    <section
      aria-labelledby="e-invoice"
      className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6"
    >
      <h3
        className="text-xl font-semibold tracking-tight text-slate-950"
        id="e-invoice"
      >
        {t("Electronic invoicing")}
      </h3>
      <ul className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white">
        <EInvoiceDocument
          canMutateBilling={canMutateBilling}
          id={invoice.id}
          kind="invoices"
          number={invoice.invoiceNumber}
        />
        {invoice.creditNotes.map(({ creditNoteNumber, id }) => (
          <EInvoiceDocument
            canMutateBilling={canMutateBilling}
            id={id}
            key={id}
            kind="credit-notes"
            number={creditNoteNumber}
          />
        ))}
      </ul>
    </section>
  );
}
