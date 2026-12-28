"use client";

import Link from "next/link";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { useGetCustomerEmailsQuery } from "@/features/customers/customers-api";
import { useGetInvoiceEmailsQuery } from "@/features/invoices/invoices-api";
import type { CustomerEmail, InvoiceEmail } from "@/features/invoices/types";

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

const KIND_LABELS: Record<InvoiceEmail["kind"], MessageKey> = {
  invoice: "Invoice",
  invoice_reminder: "Reminder",
  payment_failure: "Failed payment",
  portal_access: "Access to the portal",
};

const PENDING_REFRESH_MS = 30_000;

export function InvoiceEmails({ invoiceId }: { invoiceId: number }) {
  const { t } = useI18n();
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
      <EmailList emails={emails} />
    </div>
  );
}

/** What was written to a customer, about all their invoices and the portal. */
export function CustomerEmails({ customerId }: { customerId: number }) {
  const { t } = useI18n();
  const { data: emails } = useGetCustomerEmailsQuery(customerId);

  if (!emails) {
    return null;
  }

  return (
    <section
      aria-labelledby="customer-emails"
      className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6"
    >
      <h3
        className="text-xl font-semibold tracking-tight text-slate-950"
        id="customer-emails"
      >
        {t("Emails sent")}
      </h3>
      {emails.length === 0 ? (
        <p className="mt-3 text-sm leading-6 text-slate-600">
          {t("No email was written to this customer.")}
        </p>
      ) : (
        <div className="max-h-96 overflow-y-auto">
          <EmailList emails={emails} />
        </div>
      )}
    </section>
  );
}

function EmailList({ emails }: { emails: (InvoiceEmail | CustomerEmail)[] }) {
  const { formatDateTime, t } = useI18n();

  return (
    <ul className="mt-2 space-y-3">
      {emails.map((email) => {
        const { createdAt, id, kind, lastError, recipient, status, subject } =
          email;
        const invoice = "invoice" in email ? email.invoice : null;

        return (
          <li className="text-sm leading-6 text-slate-600" key={id}>
            <p className="break-words font-medium text-slate-800">{subject}</p>
            <p className="break-words">
              {t(KIND_LABELS[kind])}
              {invoice ? (
                <>
                  {" "}
                  <Link className="underline" href={`/invoices/${invoice.id}`}>
                    {invoice.invoiceNumber}
                  </Link>
                </>
              ) : null}{" "}
              · {recipient}
            </p>
            <p className={status === "FAILED" ? "text-red-700" : undefined}>
              {status === "SKIPPED" && lastError
                ? `${t("Email not sent")} · ${t(OUTDATED_LABELS[lastError] ?? "No longer needed")}`
                : t(STATUS_LABELS[status])}{" "}
              · {formatDateTime(createdAt)}
            </p>
            {status === "FAILED" && lastError ? (
              <p className="break-words text-red-700">{lastError}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
