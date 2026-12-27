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

/** Why an email that waited is not sent any more. */
const OUTDATED_LABELS: Record<string, MessageKey> = {
  "This invoice was canceled": "This invoice was canceled",
  "Nothing remains to pay on this invoice":
    "Nothing remains to pay on this invoice",
  "This invoice waits for a decision": "This invoice waits for a decision",
  "A payment of this invoice is in progress":
    "A payment of this invoice is in progress",
  "The reminders were turned off": "The reminders were turned off",
  "The sending of the new invoices was turned off":
    "The sending of the new invoices was turned off",
  "This company is closed": "This company is closed",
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
              {status === "SKIPPED" && lastError
                ? `${t("Email not sent")} · ${t(OUTDATED_LABELS[lastError] ?? "No longer needed")}`
                : t(STATUS_LABELS[status])}{" "}
              · {formatDateTime(createdAt)}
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
