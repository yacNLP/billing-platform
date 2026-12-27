"use client";

import { useSearchParams } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";

import { FormError } from "@/components/admin/form-field";
import {
  useDownloadPublicInvoiceMutation,
  useGetPublicInvoiceQuery,
  useStartCheckoutMutation,
  useStopPublicAutoPayMutation,
} from "@/features/online-payments/online-payments-api";
import type { PublicInvoice } from "@/features/online-payments/types";
import { I18nProvider, useI18n } from "@/i18n/i18n";
import { LocaleSwitch } from "@/i18n/locale-switch";
import { saveFile } from "@/store/api/file-response";

const CONFIRMATION_REFRESH_MS = 3_000;
const linkClassName =
  "text-sm font-medium text-[var(--color-accent)] underline underline-offset-4 disabled:opacity-60";

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** The secret is after the #: no server, and so no log, ever receives it. */
function useToken(): string | null {
  return useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash.slice(1),
    () => null,
  );
}

/** What a customer sees of an invoice, without an account. */
export function PublicInvoicePage() {
  const { t } = useI18n();
  const token = useToken();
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
    return <Card title={t("Loading invoice...")} />;
  }

  if (!data) {
    const isGone =
      !token ||
      (error && "status" in error && [400, 404].includes(Number(error.status)));

    return (
      <Card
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
      </Card>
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
  const [savesMethod, setSavesMethod] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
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

  async function pay() {
    setIsLeaving(true);
    await run(async () => {
      const { url } = await startCheckout({ savesMethod, token }).unwrap();
      window.location.assign(url);
    });
    setIsLeaving(false);
  }

  return (
    <Card
      eyebrow={companyName}
      title={t("Invoice {number}", { number: invoice.invoiceNumber })}
    >
      {invoice.isTestMode ? (
        <p className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          {t("Test mode: no real money")}
        </p>
      ) : null}
      <Status invoice={invoice} isConfirming={isConfirming} />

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
        <div className="space-y-4">
          {autoPay.isEnabled ? null : (
            <label className="flex items-start gap-3 text-sm leading-6 text-slate-700">
              <input
                checked={savesMethod}
                className="mt-1 h-4 w-4 shrink-0"
                onChange={(event) => setSavesMethod(event.target.checked)}
                type="checkbox"
              />
              <span>
                {t(
                  "Pay my next invoices automatically. I allow {company} to charge this payment method for the amount of each invoice, on its due date. I can stop it at any time from the page of an invoice.",
                  { company: companyName },
                )}
              </span>
            </label>
          )}
          <button
            className="w-full rounded-2xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isLeaving}
            onClick={pay}
            type="button"
          >
            {isLeaving
              ? t("Opening the payment page...")
              : t("Pay {amount}", { amount })}
          </button>
          <p className="text-center text-xs leading-5 text-slate-600">
            {t(
              "The payment page is run by Stripe. Neither RevenueOps nor {company} sees your card number.",
              { company: companyName },
            )}
          </p>
        </div>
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
      </div>
    </Card>
  );
}

function Status({
  invoice: { canPay, isPaymentProcessing, remainingAmount, status },
  isConfirming,
}: {
  invoice: PublicInvoice;
  isConfirming: boolean;
}) {
  const { t } = useI18n();
  const isPaid = status === "PAID";
  const message = isPaid
    ? t("This invoice is paid. Thank you.")
    : isPaymentProcessing
      ? t(
          "Your payment is on its way. The bank confirms it within a few days: there is nothing more to do.",
        )
      : isConfirming
        ? t("Your payment is being confirmed...")
        : status === "VOID" || remainingAmount === 0
          ? t("Nothing remains to pay on this invoice.")
          : canPay
            ? null
            : t(
                "This invoice cannot be paid online. Contact the company to pay it.",
              );

  return (
    <div aria-live="polite">
      {message ? (
        <p
          className={`rounded-xl border px-4 py-3 text-sm leading-6 ${
            isPaid
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-sky-200 bg-sky-50 text-sky-900"
          }`}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

function Card({
  children,
  eyebrow = "RevenueOps",
  title,
}: {
  children?: ReactNode;
  eyebrow?: string;
  title: string;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-16 sm:px-6">
      <LocaleSwitch />
      <div className="w-full max-w-lg rounded-3xl border border-[var(--color-border)] bg-white p-6 shadow-[0_24px_80px_rgba(15,23,42,0.08)] sm:p-8">
        <p className="break-words text-sm font-medium text-[var(--color-accent)]">
          {eyebrow}
        </p>
        <h1 className="mt-2 break-words text-2xl font-semibold tracking-tight text-slate-950">
          {title}
        </h1>
        <div className="mt-6 space-y-5">{children}</div>
      </div>
    </main>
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
