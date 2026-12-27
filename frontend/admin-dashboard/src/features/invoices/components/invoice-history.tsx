"use client";

import type { ReactNode } from "react";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import type { CanceledMoney } from "@/features/invoices/components/money-forms";
import { getBalance } from "@/features/invoices/remaining-amount";
import type {
  InvoiceDetails,
  OnlinePayment,
  PaymentDispute,
} from "@/features/invoices/types";
import { usePdfDownload } from "@/features/invoices/use-pdf-download";

type InvoiceHistoryProps = {
  canMutateBilling: boolean;
  invoice: InvoiceDetails;
  onCancel: (money: CanceledMoney) => void;
  /** Gives a payment made online back. */
  onRefund: (paymentId: number) => void;
};

/** Everything that changed what the customer owes, canceled entries included. */
export function InvoiceHistory({
  canMutateBilling,
  invoice,
  onCancel,
  onRefund,
}: InvoiceHistoryProps) {
  const { formatDate, formatMoney, t } = useI18n();
  const { currency } = invoice;
  const { download, isLoading } = usePdfDownload();
  const isRefundDue = getBalance(invoice) < 0;

  function describeOnline({ feeAmount, origin }: OnlinePayment): string {
    const label =
      origin === "AUTOMATIC"
        ? t("Automatic payment with Stripe")
        : t("Paid online with Stripe");

    return feeAmount === null
      ? label
      : `${label} · ${t("{amount} of fees", { amount: formatMoney(feeAmount, currency) })}`;
  }

  function describeDispute({ respondBy, status }: PaymentDispute): string {
    if (status === "lost") {
      return t("Contested by the customer: the bank took the money back.");
    }

    if (["won", "warning_closed", "prevented"].includes(status)) {
      return t("Contested by the customer: closed in your favor.");
    }

    return respondBy && status.endsWith("needs_response")
      ? t("Contested by the customer: answer in Stripe before {date}.", {
          date: formatDate(respondBy),
        })
      : t("Contested by the customer: the bank is deciding.");
  }

  return (
    <>
      <HistorySection title={t("Payments")}>
        {invoice.payments.length === 0 ? (
          <li className="px-4 py-3 text-sm text-slate-600">
            {t("No payment recorded yet.")}
          </li>
        ) : (
          invoice.payments.map((payment) => (
            <HistoryItem
              action={
                !canMutateBilling ||
                payment.status !== "SUCCESS" ||
                payment.canceledAt ? null : payment.onlinePayment ? (
                  isRefundDue ? (
                    <ItemButton
                      label={t("Refund the payment of {amount}", {
                        amount: formatMoney(payment.amount, currency),
                      })}
                      onClick={() => onRefund(payment.id)}
                    >
                      {t("Refund online")}
                    </ItemButton>
                  ) : null
                ) : (
                  <ItemButton
                    label={t("Cancel the payment of {amount}", {
                      amount: formatMoney(payment.amount, currency),
                    })}
                    onClick={() =>
                      onCancel({ type: "payment", id: payment.id })
                    }
                  >
                    {t("Cancel")}
                  </ItemButton>
                )
              }
              badge={payment.canceledAt ? "CANCELED" : payment.status}
              details={
                payment.cancelReason ??
                payment.failureReason ??
                (payment.onlinePayment
                  ? describeOnline(payment.onlinePayment)
                  : [payment.provider ?? t("Manual"), payment.providerReference]
                      .filter(Boolean)
                      .join(" · "))
              }
              key={payment.id}
              warning={payment.disputes
                .map((dispute) => describeDispute(dispute))
                .join(" · ")}
              title={`${formatMoney(payment.amount, currency)} · ${formatDate(payment.paidAt ?? payment.createdAt)}`}
            />
          ))
        )}
      </HistorySection>

      {invoice.creditNotes.length > 0 ? (
        <HistorySection title={t("Credit notes")}>
          {invoice.creditNotes.map((creditNote) => (
            <HistoryItem
              action={
                <ItemButton
                  isDisabled={isLoading}
                  label={t("Download {creditNoteNumber}", {
                    creditNoteNumber: creditNote.creditNoteNumber,
                  })}
                  onClick={() =>
                    download(
                      `/invoices/${invoice.id}/credit-notes/${creditNote.id}/pdf`,
                      creditNote.creditNoteNumber,
                    )
                  }
                >
                  {t("PDF")}
                </ItemButton>
              }
              details={creditNote.reason}
              key={creditNote.id}
              title={`${creditNote.creditNoteNumber} · ${formatMoney(creditNote.amount, currency)} · ${formatDate(creditNote.issuedAt)}`}
            />
          ))}
        </HistorySection>
      ) : null}

      {invoice.refunds.length > 0 ? (
        <HistorySection title={t("Refunds")}>
          {invoice.refunds.map((refund) => (
            <HistoryItem
              action={
                canMutateBilling &&
                !refund.canceledAt &&
                !refund.onlineStatus ? (
                  <ItemButton
                    label={t("Cancel the refund of {amount}", {
                      amount: formatMoney(refund.amount, currency),
                    })}
                    onClick={() => onCancel({ type: "refund", id: refund.id })}
                  >
                    {t("Cancel")}
                  </ItemButton>
                ) : null
              }
              badge={refund.canceledAt ? "CANCELED" : undefined}
              details={
                refund.cancelReason ??
                [
                  refund.reason,
                  refund.reference,
                  refund.onlineStatus === "SUCCEEDED"
                    ? t("Sent by Stripe")
                    : refund.onlineStatus === "PENDING"
                      ? t("On its way with Stripe")
                      : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              }
              key={refund.id}
              title={`${formatMoney(refund.amount, currency)} · ${formatDate(refund.refundedAt)}`}
            />
          ))}
        </HistorySection>
      ) : null}
    </>
  );
}

function HistorySection({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <h3 className="text-xl font-semibold tracking-tight text-slate-950">
        {title}
      </h3>
      <ul className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white">
        {children}
      </ul>
    </section>
  );
}

type Badge = "SUCCESS" | "FAILED" | "CANCELED";

const badgeClassNames: Record<Badge, string> = {
  SUCCESS: "border-emerald-200 bg-emerald-50 text-emerald-700",
  FAILED: "border-red-200 bg-red-50 text-red-700",
  CANCELED: "border-slate-200 bg-slate-100 text-slate-700",
};

const badgeLabels: Record<Badge, MessageKey> = {
  SUCCESS: "Received",
  FAILED: "Failed",
  CANCELED: "Canceled",
};

function HistoryItem({
  action,
  badge,
  details,
  title,
  warning,
}: {
  action: ReactNode;
  badge?: Badge;
  details: string;
  title: string;
  warning?: string;
}) {
  const { t } = useI18n();
  return (
    <li className="flex items-center justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p
            className={`text-sm font-semibold ${badge === "CANCELED" ? "text-slate-600 line-through" : "text-slate-950"}`}
          >
            {title}
          </p>
          {badge ? (
            <span
              className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${badgeClassNames[badge]}`}
            >
              {t(badgeLabels[badge])}
            </span>
          ) : null}
        </div>
        <p className="mt-1 break-words text-sm text-slate-600">{details}</p>
        {warning ? (
          <p className="mt-1 text-sm font-medium text-red-700">{warning}</p>
        ) : null}
      </div>
      {action}
    </li>
  );
}

function ItemButton({
  children,
  isDisabled = false,
  label,
  onClick,
}: {
  children: string;
  isDisabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      className="shrink-0 rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
      disabled={isDisabled}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}
