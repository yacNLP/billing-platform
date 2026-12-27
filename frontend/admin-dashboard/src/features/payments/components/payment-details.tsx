"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { useI18n } from "@/i18n/i18n";
import { useGetInvoiceByIdQuery } from "@/features/invoices/invoices-api";
import { getRemainingAmount } from "@/features/invoices/remaining-amount";
import { useGetPaymentByIdQuery } from "@/features/payments/payments-api";
import type { PaymentStatus } from "@/features/payments/types";

const statusClassNameMap: Record<PaymentStatus, string> = {
  SUCCESS:
    "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700",
  FAILED:
    "inline-flex rounded-full border border-red-200 bg-red-50 px-3 py-1 text-sm font-medium text-red-700",
};

function formatProviderLabel(provider: string): string {
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

type PaymentDetailsProps = {
  id: number;
};

export function PaymentDetails({ id }: PaymentDetailsProps) {
  const { formatDate, formatMoney, t } = useI18n();
  const { data, error, isLoading } = useGetPaymentByIdQuery(id);
  const { data: invoice } = useGetInvoiceByIdQuery(data?.invoiceId ?? 0, {
    skip: !data,
  });

  if (isLoading) {
    return (
      <StatePanel
        title={t("Payment details")}
        message={t("Loading payment...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        title={t("Payment details")}
        message={t("Unable to load payment.")}
      />
    );
  }

  if (!data) {
    return (
      <StatePanel
        title={t("Payment details")}
        message={t("Payment not found.")}
      />
    );
  }

  const amountLabel = formatMoney(data.amount, data.currency);
  const invoiceNumberLabel = data.invoice.invoiceNumber;
  const invoiceLabel = invoice
    ? `${invoice.invoiceNumber} · ${formatMoney(
        invoice.amountDue,
        invoice.currency,
      )}`
    : data.invoice.invoiceNumber;
  const paidAtLabel = data.paidAt ? formatDate(data.paidAt) : t("Not paid");
  const providerLabel = data.provider
    ? formatProviderLabel(data.provider)
    : t("Manual");
  const paymentSourceLabel = t("{providerLabel} payment", { providerLabel });
  const providerReferenceLabel = data.providerReference ?? t("No reference");
  const invoiceRemainingAmount = invoice ? getRemainingAmount(invoice) : null;
  const { customer } = data.invoice;
  const customerLabel = `${customer.name} · ${customer.email}`;
  const invoicePeriodLabel = invoice
    ? `${formatDate(invoice.periodStart)} → ${formatDate(invoice.periodEnd)}`
    : t("Loading invoice...");

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            {t("Payments")}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
              {t("Payment #{id}", { id: data.id })}
            </h2>
            <span className={statusClassNameMap[data.status]}>
              {t(data.status)}
            </span>
          </div>
          <p className="text-base leading-7 text-slate-600">
            {t(
              "{paymentSourceLabel} applied to {invoiceNumberLabel} · {amountLabel}",
              { paymentSourceLabel, invoiceNumberLabel, amountLabel },
            )}
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
          <div className="space-y-6">
            <DetailSection
              description={t(
                "Invoice link and payment amount recorded for reconciliation.",
              )}
              title={t("Payment overview")}
            >
              <DetailItem
                label={t("Invoice")}
                value={
                  <Link
                    className="text-[var(--color-accent)] hover:underline"
                    href={`/invoices/${data.invoiceId}`}
                  >
                    {invoiceLabel}
                  </Link>
                }
              />
              <DetailItem label={t("Amount")} value={amountLabel} />
              <DetailItem label={t("Currency")} value={data.currency} />
            </DetailSection>

            <DetailSection
              description={t(
                "Invoice context used to understand how this payment affects collection.",
              )}
              title={t("Related invoice")}
            >
              <DetailItem
                label={t("Invoice number")}
                value={invoiceNumberLabel}
              />
              <DetailItem
                label={t("Invoice status")}
                value={invoice?.status ?? t("Loading invoice...")}
              />
              <DetailItem label={t("Customer")} value={customerLabel} />
              <DetailItem
                label={t("Invoice period")}
                value={invoicePeriodLabel}
              />
              <DetailItem
                label={t("Invoice amount due")}
                value={
                  invoice
                    ? formatMoney(invoice.amountDue, invoice.currency)
                    : t("Loading invoice...")
                }
              />
              <DetailItem
                label={t("Invoice amount paid")}
                value={
                  invoice
                    ? formatMoney(invoice.amountPaid, invoice.currency)
                    : t("Loading invoice...")
                }
              />
              <DetailItem
                label={t("Invoice remaining")}
                value={
                  invoice && invoiceRemainingAmount !== null
                    ? formatMoney(invoiceRemainingAmount, invoice.currency)
                    : t("Loading invoice...")
                }
              />
            </DetailSection>

            <DetailSection
              description={t(
                "External payment provider metadata, when available.",
              )}
              title={t("Provider details")}
            >
              <DetailItem label={t("Provider")} value={providerLabel} />
              <DetailItem
                label={t("Provider reference")}
                value={providerReferenceLabel}
              />
            </DetailSection>
          </div>

          <aside className="space-y-6">
            <DetailSection
              description={t("Current payment outcome and audit timestamps.")}
              title={t("Status & lifecycle")}
            >
              <DetailItem
                label={t("Current status")}
                value={
                  <span className={statusClassNameMap[data.status]}>
                    {t(data.status)}
                  </span>
                }
              />
              <DetailItem label={t("Paid at")} value={paidAtLabel} />
              {data.canceledAt ? (
                <>
                  <DetailItem
                    label={t("Canceled")}
                    value={formatDate(data.canceledAt)}
                  />
                  <DetailItem
                    label={t("Reason")}
                    value={data.cancelReason ?? ""}
                  />
                </>
              ) : null}
              <DetailItem
                label={t("Created")}
                value={formatDate(data.createdAt)}
              />
              <DetailItem
                label={t("Updated")}
                value={formatDate(data.updatedAt)}
              />
            </DetailSection>

            {data.status === "FAILED" ? (
              <DetailSection
                description={t("Failure context returned by the payment flow.")}
                title={t("Failure context")}
              >
                <DetailItem
                  label={t("Failure reason")}
                  value={data.failureReason ?? t("No failure recorded")}
                />
              </DetailSection>
            ) : null}
          </aside>
        </div>
      </section>
    </main>
  );
}

type DetailSectionProps = {
  children: ReactNode;
  description: string;
  title: string;
};

function DetailSection({ children, description, title }: DetailSectionProps) {
  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <div className="space-y-2">
        <h3 className="text-xl font-semibold tracking-tight text-slate-950">
          {title}
        </h3>
        <p className="text-sm leading-6 text-slate-600">{description}</p>
      </div>

      <dl className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white">
        {children}
      </dl>
    </section>
  );
}

type DetailItemProps = {
  label: string;
  value: ReactNode;
};

function DetailItem({ label, value }: DetailItemProps) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="text-sm font-medium text-slate-600">{label}</dt>
      <dd className="break-words text-sm font-semibold text-slate-950 sm:text-right">
        {value}
      </dd>
    </div>
  );
}

type StatePanelProps = {
  title: string;
  message: string;
};

function StatePanel({ title, message }: StatePanelProps) {
  const { t } = useI18n();
  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            {t("Payments")}
          </p>
          <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
            {title}
          </h2>
          <p className="text-base leading-7 text-slate-600">{message}</p>
        </div>
      </section>
    </main>
  );
}
