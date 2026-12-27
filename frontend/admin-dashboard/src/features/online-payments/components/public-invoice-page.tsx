"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { FormError } from "@/components/admin/form-field";
import { PublicCard } from "@/components/public/public-card";
import { useHashToken } from "@/components/public/use-hash-token";
import {
  PayForm,
  PaymentStatus,
  TestModeNotice,
} from "@/features/online-payments/components/pay-form";
import {
  useDownloadPublicInvoiceMutation,
  useGetPublicInvoiceQuery,
  useStartCheckoutMutation,
  useStopPublicAutoPayMutation,
} from "@/features/online-payments/online-payments-api";
import type { PublicInvoice } from "@/features/online-payments/types";
import { I18nProvider, useI18n } from "@/i18n/i18n";
import { saveFile } from "@/store/api/file-response";

const CONFIRMATION_REFRESH_MS = 3_000;
const linkClassName =
  "text-sm font-medium text-[var(--color-accent)] underline underline-offset-4 disabled:opacity-60";

/** What a customer sees of an invoice, without an account. */
export function PublicInvoicePage() {
  const { t } = useI18n();
  const token = useHashToken();
  const isBack = useSearchParams().get("result") === "success";
  const [isConfirmed, setIsConfirmed] = useState(false);
  const { data, error, isLoading } = useGetPublicInvoiceQuery(token ?? "", {
    skip: !token,
    // Until Stripe confirms what the customer just paid.
    pollingInterval: isBack && !isConfirmed ? CONFIRMATION_REFRESH_MS : 0,
  });

  if (data && !isConfirmed && (!data.canPay || data.isPaymentProcessing)) {
    setIsConfirmed(true);
  }

  if (token === null || isLoading) {
    return <PublicCard title={t("Loading invoice...")} />;
  }

  if (!data) {
    const isGone =
      !token ||
      (error && "status" in error && [400, 404].includes(Number(error.status)));

    return (
      <PublicCard
        title={
          isGone ? t("This link does not work") : t("Unable to load invoice.")
        }
      >
        <p className="text-sm leading-6 text-slate-600">
          {isGone
            ? t(
                "It is incomplete, or it was replaced. Ask the company that sent it for a new one.",
              )
            : t("Try again in a moment.")}
        </p>
      </PublicCard>
    );
  }

  // In the language that the company chose for this customer.
  return (
    <I18nProvider initialLocale={data.locale}>
      <Invoice
        invoice={data}
        isConfirming={isBack && data.canPay}
        token={token}
      />
    </I18nProvider>
  );
}

function Invoice({
  invoice,
  isConfirming,
  token,
}: {
  invoice: PublicInvoice;
  isConfirming: boolean;
  token: string;
}) {
  const { formatDate, formatMoney, getErrorMessage, t } = useI18n();
  const { autoPay, companyName, currency, remainingAmount } = invoice;
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [startCheckout] = useStartCheckoutMutation();
  const [downloadPdf, { isLoading: isDownloading }] =
    useDownloadPublicInvoiceMutation();
  const [stopAutoPay, { isLoading: isStopping }] =
    useStopPublicAutoPayMutation();
  const amount = formatMoney(remainingAmount, currency);

  async function run(action: () => Promise<void>) {
    setErrorMessage(null);

    try {
      await action();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Try again in a moment.")));
    }
  }

  return (
    <PublicCard
      eyebrow={companyName}
      title={t("Invoice {number}", { number: invoice.invoiceNumber })}
    >
      {invoice.isTestMode ? <TestModeNotice /> : null}
      <PaymentStatus invoice={invoice} isConfirming={isConfirming} />

      <dl className="divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)]">
        <Row label={t("Customer")} value={invoice.customerName} />
        <Row label={t("Issued")} value={formatDate(invoice.issuedAt)} />
        <Row label={t("Due date")} value={formatDate(invoice.dueAt)} />
        <Row
          label={t("Total")}
          value={formatMoney(invoice.amountDue, currency)}
        />
        {invoice.amountCredited > 0 ? (
          <Row
            label={t("Amount credited")}
            value={formatMoney(invoice.amountCredited, currency)}
          />
        ) : null}
        {invoice.amountPaid > 0 ? (
          <Row
            label={t("Amount paid")}
            value={formatMoney(invoice.amountPaid, currency)}
          />
        ) : null}
        <Row label={t("Remaining amount")} value={amount} />
      </dl>

      {invoice.canPay && !isConfirming ? (
        <PayForm
          amount={amount}
          companyName={companyName}
          consentText="Pay my next invoices automatically. I allow {company} to charge this payment method for the amount of each invoice, on its due date. I can stop it at any time from the page of an invoice."
          isAutoPayEnabled={autoPay.isEnabled}
          start={(savesMethod) =>
            startCheckout({ savesMethod, token }).unwrap()
          }
        />
      ) : null}
      <FormError message={errorMessage} />

      {autoPay.isEnabled ? (
        <div className="rounded-xl bg-[var(--color-surface-muted)] px-4 py-3 text-sm leading-6 text-slate-700">
          <p>
            {t("Your invoices are paid automatically with {method}.", {
              method: autoPay.method ?? t("a saved method"),
            })}
          </p>
          <button
            className={linkClassName}
            disabled={isStopping}
            onClick={() =>
              run(async () => {
                await stopAutoPay(token).unwrap();
              })
            }
            type="button"
          >
            {t("Stop the automatic payments")}
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          className={linkClassName}
          disabled={isDownloading}
          onClick={() =>
            run(async () => {
              saveFile(
                await downloadPdf(token).unwrap(),
                `${invoice.invoiceNumber}.pdf`,
              );
            })
          }
          type="button"
        >
          {isDownloading ? t("Downloading...") : t("Download PDF")}
        </button>
        {invoice.companyEmail ? (
          <a className={linkClassName} href={`mailto:${invoice.companyEmail}`}>
            {t("Contact {company}", { company: companyName })}
          </a>
        ) : null}
        {invoice.portalUrl ? (
          <a className={linkClassName} href={invoice.portalUrl}>
            {t("See all my invoices")}
          </a>
        ) : null}
      </div>
    </PublicCard>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="break-words text-right text-sm font-semibold text-slate-950">
        {value}
      </dd>
    </div>
  );
}
