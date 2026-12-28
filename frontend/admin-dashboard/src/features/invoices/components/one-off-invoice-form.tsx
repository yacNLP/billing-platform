"use client";

import { useId, useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useToast } from "@/components/admin/toast-provider";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { CustomerSelect } from "@/features/customers/components/customer-select";
import { useGetCustomerByIdQuery } from "@/features/customers/customers-api";
import type { CustomerSummary } from "@/features/customers/types";
import {
  InvoiceLinesEditor,
  toInvoiceLine,
  type LineDraft,
  type VatMode,
} from "@/features/invoices/components/invoice-lines-editor";
import { MissingDetailsNotice } from "@/features/invoices/components/missing-details-notice";
import {
  type InvoiceDraft,
  useDeleteInvoiceDraftMutation,
  useIssueInvoiceDraftMutation,
  useSaveInvoiceDraftMutation,
} from "@/features/invoices/invoice-drafts-api";
import { usePdfDownload } from "@/features/invoices/use-pdf-download";
import { ProductSelect } from "@/features/products/components/product-select";
import type { TenantSettings } from "@/features/tenant-settings/types";
import { useI18n } from "@/i18n/i18n";
import { toAmountInput } from "@/lib/money";

const buttonClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

const toDay = (value: string | Date) =>
  new Date(value).toISOString().slice(0, 10);

function addDays(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);

  return toDay(date);
}

const emptyLine = (key: number, vatRate: string): LineDraft => ({
  key,
  description: "",
  quantity: "1",
  unitAmount: "",
  discount: "",
  vatRate,
});

const isEmpty = (line: LineDraft) =>
  !line.description.trim() && !line.unitAmount.trim();

type OneOffInvoiceFormProps = {
  /** Null to start a new one. */
  draft: InvoiceDraft | null;
  onDone: (message: string) => void;
  onIssued: (invoiceId: number) => void;
  settings: TenantSettings;
};

/**
 * An invoice without a subscription. It is a draft first: what was typed is kept
 * when the API refuses to issue it.
 */
export function OneOffInvoiceForm({
  draft,
  onDone,
  onIssued,
  settings,
}: OneOffInvoiceFormProps) {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const usualRate = String((settings.vatRate ?? 2000) / 100);
  const [saved, setSaved] = useState(draft);
  const currency = saved?.currency ?? settings.defaultCurrency;
  const [customer, setCustomer] = useState<CustomerSummary | null>(
    draft?.customer ?? null,
  );
  const [lines, setLines] = useState<LineDraft[]>(() =>
    draft && draft.lines.length > 0
      ? draft.lines.map((line, index) => ({
          key: index + 1,
          description: line.description,
          quantity: String(line.quantity),
          unitAmount: toAmountInput(line.unitAmount, draft.currency),
          discount: line.discountAmount
            ? toAmountInput(line.discountAmount, draft.currency)
            : "",
          vatRate: line.vatRate ? String(line.vatRate / 100) : usualRate,
        }))
      : [emptyLine(1, usualRate)],
  );
  const [fields, setFields] = useState({
    serviceStart: toDay(draft?.serviceStart ?? new Date()),
    serviceEnd: toDay(draft?.serviceEnd ?? new Date()),
    issuedOn: draft?.issuedOn ? toDay(draft.issuedOn) : "",
    dueOn: draft ? toDay(draft.dueOn) : addDays(settings.paymentTerms),
    terms: draft?.terms ?? "",
  });
  const [question, setQuestion] = useState<"issue" | "delete" | null>(null);
  const { data: details } = useGetCustomerByIdQuery(customer?.id ?? 0, {
    skip: !customer,
  });
  const [saveDraft, saving] = useSaveInvoiceDraftMutation();
  const [issueDraft, issuing] = useIssueInvoiceDraftMutation();
  const [deleteDraft, deleting] = useDeleteInvoiceDraftMutation();
  const { download, isLoading: isDownloading } = usePdfDownload();
  const isBusy =
    saving.isLoading ||
    issuing.isLoading ||
    deleting.isLoading ||
    isDownloading;
  const vatMode: VatMode = !settings.vatRegime
    ? "NONE"
    : settings.vatRegime === "STANDARD" &&
        (!details || details.vatTreatment === "DOMESTIC")
      ? "TYPED"
      : "ZERO";
  const termsId = useId();

  async function save(): Promise<InvoiceDraft> {
    if (!customer) {
      throw new Error(t("Please select a customer."));
    }

    const newLines = lines
      .filter((line) => !isEmpty(line))
      .map((line) => toInvoiceLine(line, currency, vatMode));
    const validLines = newLines.filter((line) => line !== null);

    if (validLines.length < newLines.length) {
      throw new Error(
        t(
          "Each line needs a description, a whole quantity, a valid price, a discount lower than this price and a VAT rate above 0.",
        ),
      );
    }

    const result = await saveDraft({
      draft: saved,
      input: {
        customerId: customer.id,
        lines: validLines,
        ...fields,
        issuedOn: fields.issuedOn || null,
      },
    }).unwrap();
    setSaved(result);

    return result;
  }

  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await save();

    return t("Draft saved.");
  }, onDone);
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setActionError(null);

    try {
      await action();
    } catch (error) {
      setQuestion(null);
      setActionError(
        error instanceof Error
          ? error.message
          : getErrorMessage(error, t("Unable to save. Try again.")),
      );
    }
  }

  const preview = () =>
    run(async () => {
      const { id } = await save();
      await download(`/invoice-drafts/${id}/pdf`, `draft-${id}`);
    });
  const issue = () =>
    run(async () => {
      const invoice = await issueDraft(await save()).unwrap();
      showToast(
        t("Invoice {invoiceNumber} issued.", {
          invoiceNumber: invoice.invoiceNumber,
        }),
      );
      onIssued(invoice.id);
    });
  const remove = () =>
    run(async () => {
      if (saved) {
        await deleteDraft(saved).unwrap();
      }

      onDone(t("Draft deleted."));
    });

  const bind = (field: Exclude<keyof typeof fields, "terms">) => ({
    disabled: isBusy,
    onChange: (value: string) =>
      setFields((current) => ({ ...current, [field]: value })),
    type: "date",
    value: fields[field],
  });

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <MissingDetailsNotice customer={customer} />
      <CustomerSelect
        disabled={isBusy}
        id="one-off-customer"
        label={t("Customer *")}
        onChange={setCustomer}
        placeholder={t("Search by name or email")}
        required
        value={customer}
      />

      <ProductSelect
        disabled={isBusy}
        id="one-off-product"
        // Empty again after each choice.
        key={lines.length}
        label={t("Add a line from a product")}
        onChange={(product) => {
          if (product) {
            const others = lines.filter((line) => !isEmpty(line));
            const key = Math.max(0, ...lines.map((line) => line.key)) + 1;
            setLines([
              ...others,
              { ...emptyLine(key, usualRate), description: product.name },
            ]);
          }
        }}
        placeholder={t("Optional: search a product")}
      />
      <InvoiceLinesEditor
        currency={currency}
        lines={lines}
        onChange={setLines}
        vatMode={vatMode}
      />

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <FormField
          label={t("Service from *")}
          required
          {...bind("serviceStart")}
          onChange={(serviceStart) =>
            setFields((current) => ({
              ...current,
              serviceStart,
              // Most of them last one day.
              serviceEnd:
                current.serviceEnd === current.serviceStart ||
                current.serviceEnd < serviceStart
                  ? serviceStart
                  : current.serviceEnd,
            }))
          }
        />
        <FormField
          label={t("Service until (included) *")}
          min={fields.serviceStart}
          required
          {...bind("serviceEnd")}
        />
        <FormField
          hint={t("Empty: the day when you issue it.")}
          label={t("Issue date")}
          max={addDays(0)}
          {...bind("issuedOn")}
        />
        <FormField
          label={t("Due at *")}
          min={fields.issuedOn || undefined}
          required
          {...bind("dueOn")}
        />
      </div>
      <div className="space-y-2">
        <label className="text-sm font-medium text-slate-700" htmlFor={termsId}>
          {t("Payment terms or reference, printed on this invoice")}
        </label>
        <textarea
          className="min-h-24 w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
          disabled={isBusy}
          id={termsId}
          maxLength={1000}
          onChange={({ target }) =>
            setFields((current) => ({ ...current, terms: target.value }))
          }
          value={fields.terms}
        />
      </div>

      <FormError message={actionError ?? errorMessage} />
      {question ? (
        <ConfirmActionPanel
          confirmLabel={
            question === "issue" ? t("Issue the invoice") : t("Delete")
          }
          isLoading={isBusy}
          message={
            question === "issue"
              ? t(
                  "It gets its number and cannot be changed any more: only a credit note corrects it.",
                )
              : t("What was typed is lost.")
          }
          onCancel={() => setQuestion(null)}
          onConfirm={question === "issue" ? issue : remove}
          title={
            question === "issue"
              ? t("Issue this invoice for good?")
              : t("Delete this draft?")
          }
          variant={question === "issue" ? "warning" : "danger"}
        />
      ) : (
        <div className="flex flex-wrap gap-3">
          <button
            className="rounded-xl bg-[var(--color-accent)] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--color-accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isBusy}
            onClick={() => {
              setActionError(null);
              setQuestion("issue");
            }}
            type="button"
          >
            {t("Issue the invoice")}
          </button>
          <SubmitButton isLoading={isBusy}>{t("Save draft")}</SubmitButton>
          <button
            className={buttonClassName}
            disabled={isBusy}
            onClick={preview}
            type="button"
          >
            {t("Preview the PDF")}
          </button>
          {saved ? (
            <button
              className={buttonClassName}
              disabled={isBusy}
              onClick={() => setQuestion("delete")}
              type="button"
            >
              {t("Delete")}
            </button>
          ) : null}
        </div>
      )}
    </form>
  );
}
