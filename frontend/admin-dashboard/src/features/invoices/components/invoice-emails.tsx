"use client";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { useGetInvoiceEmailsQuery } from "@/features/invoices/invoices-api";
import type { InvoiceEmail } from "@/features/invoices/types";

const STATUS_LABELS: Record<InvoiceEmail["status"], MessageKey> = {
  PENDING: "Not sent yet, retried automatically",
  SENT: "Sent",
  SKIPPED: "Not sent: email delivery is disabled",
  FAILED: "Failed",
};

const PENDING_REFRESH_MS = 30_000;

export function InvoiceEmails({ invoiceId }: { invoiceId: number }) {
  const { formatDateTime, t } = useI18n();
  const { data: emails = [] } = useGetInvoiceEmailsQuery(invoiceId, {
    pollingInterval: PENDING_REFRESH_MS,
    skipPollingIfUnfocused: true,
  });

  if (emails.length === 0) {
    return null;
  }

  return (
    <div className="mt-5 border-t border-[var(--color-border)] pt-4">
      <h4 className="text-sm font-semibold text-slate-950">{t("Emails")}</h4>
      <ul className="mt-2 space-y-3">
        {emails.map(({ createdAt, id, kind, lastError, recipient, status }) => (
          <li className="text-sm leading-6 text-slate-600" key={id}>
            <p className="break-words font-medium text-slate-800">
              {recipient}
            </p>
            <p className={status === "FAILED" ? "text-red-700" : undefined}>
              {kind === "invoice_reminder" ? `${t("Reminder")} · ` : null}
              {kind === "payment_failure" ? `${t("Failed payment")} · ` : null}
              {t(STATUS_LABELS[status])} · {formatDateTime(createdAt)}
            </p>
            {status === "FAILED" && lastError ? (
              <p className="break-words text-red-700">{lastError}</p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
