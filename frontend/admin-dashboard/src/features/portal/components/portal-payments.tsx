"use client";

import Link from "next/link";
import { useState } from "react";

import { DataTable } from "@/components/admin/data-table";
import { PaginationControls } from "@/components/admin/pagination-controls";
import {
  Badge,
  PortalMessage,
  PortalSection,
  portalLinkClassName,
  usePortal,
  type Tone,
} from "@/features/portal/components/portal-ui";
import { useGetMovementsQuery } from "@/features/portal/portal-api";
import type { PortalMovement } from "@/features/portal/types";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";

const STATUSES: Record<PortalMovement["status"], [MessageKey, Tone]> = {
  SUCCESS: ["Went through", "good"],
  PENDING: ["In progress", "warning"],
  FAILED: ["Not completed", "bad"],
  CANCELED: ["Voided", "neutral"],
};

export function PortalPayments() {
  const { formatDate, formatMoney, t } = useI18n();
  const { path } = usePortal();
  const [page, setPage] = useState(1);
  const { data, isError } = useGetMovementsQuery(page);

  if (!data || data.data.length === 0) {
    return (
      <PortalSection title={t("Payments")}>
        <PortalMessage>
          {data
            ? t("You have no payment yet.")
            : isError
              ? t("Try again in a moment.")
              : t("Loading...")}
        </PortalMessage>
      </PortalSection>
    );
  }

  return (
    <PortalSection title={t("Payments")}>
      <DataTable
        caption={t("Payments")}
        columns={[
          { label: t("Date") },
          { label: t("Type") },
          { label: t("Amount"), isNumber: true },
          { label: t("Status") },
          { label: t("Invoice") },
        ]}
        rows={data.data.map((movement) => {
          const [status, tone] = STATUSES[movement.status];

          return {
            key: movement.key,
            cells: [
              formatDate(movement.date),
              movement.kind === "PAYMENT" ? t("Payment") : t("Refund"),
              formatMoney(movement.amount, movement.currency),
              <Badge key="status" tone={tone}>
                {t(status)}
              </Badge>,
              <Link
                className={portalLinkClassName}
                href={`${path}/invoices/${movement.invoiceId}`}
                key="invoice"
              >
                {movement.invoiceNumber}
              </Link>,
            ],
          };
        })}
      />
      {data.totalPages > 1 ? (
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
