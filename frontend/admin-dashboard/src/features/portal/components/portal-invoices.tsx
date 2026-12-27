"use client";

import Link from "next/link";
import { useState } from "react";

import { DataTable } from "@/components/admin/data-table";
import { PaginationControls } from "@/components/admin/pagination-controls";
import {
  Badge,
  PdfButton,
  PortalMessage,
  PortalSection,
  portalLinkClassName,
  usePortal,
  type Tone,
} from "@/features/portal/components/portal-ui";
import { useGetInvoicesQuery } from "@/features/portal/portal-api";
import type { PortalInvoice } from "@/features/portal/types";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";

export function PortalInvoices() {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const { data, isError } = useGetInvoicesQuery(page);

  return (
    <PortalSection title={t("Invoices")}>
      {data ? (
        data.data.length > 0 ? (
          <InvoicesTable invoices={data.data} />
        ) : (
          <PortalMessage>{t("You have no invoice yet.")}</PortalMessage>
        )
      ) : (
        <PortalMessage>
          {isError ? t("Try again in a moment.") : t("Loading...")}
        </PortalMessage>
      )}
      {data && data.totalPages > 1 ? (
        <PaginationControls
          currentPage={data.page}
          displayedResults={data.data.length}
          onPageChange={setPage}
          totalPages={data.totalPages}
        />
      ) : null}
    </PortalSection>
  );
}

export function InvoicesTable({ invoices }: { invoices: PortalInvoice[] }) {
  const { formatDate, formatMoney, t } = useI18n();
  const { path } = usePortal();

  return (
    <DataTable
      caption={t("Invoices")}
      columns={[
        { label: t("Number") },
        { label: t("Status") },
        { label: t("Remaining"), isNumber: true },
        { label: t("Total"), isNumber: true },
        { label: t("Issued") },
        { label: t("Due date") },
        { label: t("File") },
      ]}
      rows={invoices.map((invoice) => ({
        key: invoice.id,
        cells: [
          <Link
            className={portalLinkClassName}
            href={`${path}/invoices/${invoice.id}`}
            key="number"
          >
            {invoice.invoiceNumber}
          </Link>,
          <InvoiceBadge invoice={invoice} key="status" />,
          formatMoney(invoice.remainingAmount, invoice.currency),
          formatMoney(invoice.amountDue, invoice.currency),
          formatDate(invoice.issuedAt),
          formatDate(invoice.dueAt),
          <PdfButton
            invoiceId={invoice.id}
            key="file"
            number={invoice.invoiceNumber}
          />,
        ],
      }))}
    />
  );
}

export function InvoiceBadge({
  invoice: { dueAt, remainingAmount, status },
}: {
  invoice: PortalInvoice;
}) {
  const { t } = useI18n();
  const isOpen = status === "ISSUED" || status === "OVERDUE";
  // The invoices are marked as late once a day.
  const isLate = status === "OVERDUE" || new Date(dueAt) < new Date();
  const [label, tone]: [MessageKey, Tone] =
    status === "VOID"
      ? ["Voided", "neutral"]
      : !isOpen || remainingAmount === 0
        ? ["Settled", "good"]
        : isLate
          ? ["Late", "bad"]
          : ["To pay", "warning"];

  return <Badge tone={tone}>{t(label)}</Badge>;
}
