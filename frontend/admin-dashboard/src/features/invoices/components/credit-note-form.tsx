"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import {
  FormError,
  FormField,
  SelectField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { Total } from "@/features/invoices/components/invoice-lines";
import {
  useCreateCreditNoteMutation,
  usePreviewCreditNoteQuery,
} from "@/features/invoices/invoices-api";
import type {
  CreditNoteRequest,
  InvoiceDetails,
} from "@/features/invoices/types";
import { toMinorUnits } from "@/lib/money";

type CreditNoteFormProps = {
  invoice: InvoiceDetails;
  onSaved: (message: string) => void;
};

export function CreditNoteForm({ invoice, onSaved }: CreditNoteFormProps) {
  const { formatMoney, getErrorMessage, t } = useI18n();
  const { currency, id, lines } = invoice;
  const [scope, setScope] = useState<"full" | "partial">("full");
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [reason, setReason] = useState("");
  const [createCreditNote, { isLoading }] = useCreateCreditNoteMutation();
  // An invoice older than the lines is credited as a whole.
  const creditable =
    lines.length > 0
      ? lines.map((line) => ({
          id: line.id,
          label: line.description,
          left: line.amount - getCredited(invoice, line.id),
        }))
      : [
          {
            id: 0,
            label: t("Amount"),
            left: invoice.amountDue - invoice.amountCredited,
          },
        ];
  const typed = creditable
    .filter((line) => amounts[line.id]?.trim())
    .map((line) => ({
      invoiceLineId: line.id,
      amount: toMinorUnits(amounts[line.id], currency),
      left: line.left,
    }));
  const isInvalid = typed.some(
    ({ amount, left }) => amount === null || amount > left,
  );
  const request = toRequest();
  const {
    currentData: preview,
    error: previewError,
    isFetching,
  } = usePreviewCreditNoteQuery(
    { id, body: request ?? {} },
    { refetchOnMountOrArgChange: true, skip: !request },
  );
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    if (!request || !preview) {
      throw new Error(t("Enter the amounts to credit first."));
    }

    const { creditNoteNumber } = await createCreditNote({
      id,
      body: { ...request, reason, remainingAfter: preview.remainingAfter },
    }).unwrap();

    return t("Credit note {creditNoteNumber} created.", { creditNoteNumber });
  }, onSaved);

  function toRequest(): CreditNoteRequest | null {
    if (scope === "full") {
      return {};
    }

    if (typed.length === 0 || isInvalid) {
      return null;
    }

    return lines.length > 0
      ? {
          lines: typed.map(({ amount, invoiceLineId }) => ({
            invoiceLineId,
            amount: amount ?? 0,
          })),
        }
      : { amount: typed[0].amount ?? 0 };
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
        {t(
          "A credit note cannot be changed or deleted. To correct an invoice, credit it in full, then create the right one for the same period.",
        )}
      </p>
      <SelectField
        label={t("What to credit")}
        onChange={setScope}
        options={[
          { label: t("All that is left of the invoice"), value: "full" },
          { label: t("A part of it"), value: "partial" },
        ]}
        value={scope}
      />
      {scope === "partial"
        ? creditable
            .filter(({ left }) => left > 0)
            .map((line) => (
              <FormField
                hint={t("{left} left{suffix}", {
                  left: formatMoney(line.left, currency),
                  suffix:
                    invoice.amountTax === null ? "" : t(", excluding VAT"),
                })}
                inputMode="decimal"
                key={line.id}
                label={line.label}
                onChange={(value) =>
                  setAmounts((current) => ({ ...current, [line.id]: value }))
                }
                placeholder="0.00"
                value={amounts[line.id] ?? ""}
              />
            ))
        : null}
      {isInvalid ? (
        <FormError
          message={t(
            "Each amount must be valid, and at most what is left of its line.",
          )}
        />
      ) : null}
      <FormField
        hint={t("Printed on the credit note.")}
        label={t("Reason")}
        maxLength={500}
        onChange={setReason}
        required
        value={reason}
      />
      {preview ? (
        <dl
          aria-busy={isFetching}
          className="space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm"
        >
          {preview.amountTax !== null ? (
            <Total
              label={t("VAT credited")}
              value={formatMoney(preview.amountTax, currency)}
            />
          ) : null}
          <Total
            isStrong
            label={t("Total credited")}
            value={formatMoney(preview.amount, currency)}
          />
          {preview.remainingAfter < 0 ? (
            <Total
              label={t("Then to give back to the customer")}
              value={formatMoney(-preview.remainingAfter, currency)}
            />
          ) : (
            <Total
              label={t("Then still due")}
              value={formatMoney(preview.remainingAfter, currency)}
            />
          )}
        </dl>
      ) : null}
      <FormError
        message={
          errorMessage ??
          (previewError
            ? getErrorMessage(previewError, t("Unable to compute the credit."))
            : null)
        }
      />
      <SubmitButton isLoading={isLoading}>
        {t("Create credit note")}
      </SubmitButton>
    </form>
  );
}

function getCredited(invoice: InvoiceDetails, lineId: number): number {
  return invoice.creditNotes
    .flatMap(({ lines }) => lines)
    .filter(({ invoiceLineId }) => invoiceLineId === lineId)
    .reduce((sum, { amount }) => sum + amount, 0);
}
