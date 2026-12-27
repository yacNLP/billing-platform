"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { DataTable } from "@/components/admin/data-table";
import {
  PayForm,
  PaymentStatus,
} from "@/features/online-payments/components/pay-form";
import { InvoiceBadge } from "@/features/portal/components/portal-invoices";
import {
  DetailRow,
  DetailRows,
  PdfButton,
  PortalMessage,
  PortalSection,
  portalLinkClassName,
  usePortal,
} from "@/features/portal/components/portal-ui";
import {
  useGetInvoiceQuery,
  usePayInvoiceMutation,
} from "@/features/portal/portal-api";
import { useI18n } from "@/i18n/i18n";
import { formatVatRate } from "@/lib/vat";

const CONFIRMATION_REFRESH_MS = 3_000;

export function PortalInvoicePage({ id }: { id: number }) {
  const { formatDate, formatMoney, t } = useI18n();
  const { company, path, payment } = usePortal();
  const isBack = useSearchParams().get("result") === "success";
  const [isConfirmed, setIsConfirmed] = useState(false);
  const { data: invoice, error } = useGetInvoiceQuery(id, {
    refetchOnMountOrArgChange: true,
    // Until Stripe confirms what the customer just paid.
    pollingInterval: isBack && !isConfirmed ? CONFIRMATION_REFRESH_MS : 0,
  });
  const [pay] = usePayInvoiceMutation();
  const backLink = (
    <Link className={portalLinkClassName} href={`${path}/invoices`}>
      {t("All my invoices")}
    </Link>
  );

  if (
    invoice &&
    !isConfirmed &&
    (!invoice.canPay || invoice.isPaymentProcessing)
  ) {
    setIsConfirmed(true);
  }

  if (!invoice) {
    const isMissing =
      error && "status" in error && [400, 404].includes(Number(error.status));

    return (
      <PortalSection action={backLink} title={t("Invoice")}>
        <PortalMessage>
          {isMissing
            ? t("This invoice does not exist.")
            : error
              ? t("Try again in a moment.")
              : t("Loading invoice...")}
        </PortalMessage>
      </PortalSection>
    );
  }

  const money = (amount: number) => formatMoney(amount, invoice.currency);
  const isConfirming = isBack && invoice.canPay;
  const { bankAccount } = invoice;
  const hasTransfer =
    bankAccount !== null &&
    invoice.remainingAmount > 0 &&
    invoice.status !== "VOID" &&
    !invoice.isPaymentProcessing;

  return (
    <>
      <PortalSection
        action={backLink}
        title={t("Invoice {number}", { number: invoice.invoiceNumber })}
      >
        <InvoiceBadge invoice={invoice} />
        {hasTransfer ? null : (
          <PaymentStatus invoice={invoice} isConfirming={isConfirming} />
        )}
        <DetailRows>
          <DetailRow label={t("Issued")} value={formatDate(invoice.issuedAt)} />
          <DetailRow label={t("Due date")} value={formatDate(invoice.dueAt)} />
          <DetailRow label={t("Total")} value={money(invoice.amountDue)} />
          {invoice.amountCredited > 0 ? (
            <DetailRow
              label={t("Amount credited")}
              value={money(invoice.amountCredited)}
            />
          ) : null}
          {invoice.amountPaid > 0 ? (
            <DetailRow
              label={t("Amount paid")}
              value={money(invoice.amountPaid)}
            />
          ) : null}
          <DetailRow
            label={t("Remaining amount")}
            value={money(invoice.remainingAmount)}
          />
        </DetailRows>
        {hasTransfer ? (
          <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-4">
            <p className="text-sm font-semibold text-sky-950">
              {t("To pay by bank transfer")}
            </p>
            <DetailRows>
              <DetailRow
                label={t("Amount")}
                value={money(invoice.remainingAmount)}
              />
              <DetailRow
                label="IBAN"
                value={bankAccount.iban.replace(/(.{4})(?=.)/g, "$1 ")}
              />
              {bankAccount.bic ? (
                <DetailRow label="BIC" value={bankAccount.bic} />
              ) : null}
              <DetailRow
                label={t("Reference to give")}
                value={invoice.invoiceNumber}
              />
            </DetailRows>
          </div>
        ) : null}
        {invoice.canPay && !isConfirming ? (
          <div className="mx-auto max-w-lg">
            <PayForm
              amount={money(invoice.remainingAmount)}
              companyName={company.name}
              consentText="Pay my next invoices automatically. I allow {company} to charge this payment method for the amount of each invoice, on its due date. I can stop it at any time from my customer area."
              isAutoPayEnabled={payment.autoPay.isEnabled}
              start={(savesMethod) => pay({ id, savesMethod }).unwrap()}
            />
          </div>
        ) : null}
        <PdfButton
          invoiceId={id}
          label={t("Download PDF")}
          number={invoice.invoiceNumber}
        />
      </PortalSection>

      {invoice.lines.length > 0 ? (
        <PortalSection title={t("What is billed")}>
          <DataTable
            caption={t("What is billed")}
            columns={[
              { label: t("Description") },
              { label: t("Quantity"), isNumber: true },
              { label: t("Unit price excl. VAT"), isNumber: true },
              { label: t("Discount"), isNumber: true },
              { label: t("VAT"), isNumber: true },
              { label: t("Amount excl. VAT"), isNumber: true },
            ]}
            rows={invoice.lines.map((line, index) => ({
              key: index,
              cells: [
                <span
                  className="block min-w-40 max-w-72 whitespace-normal"
                  key="description"
                >
                  {line.description}
                </span>,
                line.quantity,
                money(line.unitAmount),
                line.discountAmount > 0 ? money(-line.discountAmount) : "–",
                line.vatRate === null ? "–" : formatVatRate(line.vatRate),
                money(line.amount),
              ],
            }))}
          />
        </PortalSection>
      ) : null}

      {invoice.creditNotes.length > 0 ? (
        <PortalSection title={t("Credit notes")}>
          <DataTable
            caption={t("Credit notes")}
            columns={[
              { label: t("Number") },
              { label: t("Issued") },
              { label: t("Total"), isNumber: true },
              { label: t("File") },
            ]}
            rows={invoice.creditNotes.map((note) => ({
              key: note.id,
              cells: [
                note.creditNoteNumber,
                formatDate(note.issuedAt),
                money(note.amount),
                <PdfButton
                  creditNoteId={note.id}
                  invoiceId={id}
                  key="file"
                  number={note.creditNoteNumber}
                />,
              ],
            }))}
          />
        </PortalSection>
      ) : null}
    </>
  );
}
