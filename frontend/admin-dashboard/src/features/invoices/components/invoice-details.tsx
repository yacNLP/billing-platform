"use client";

import type { ReactNode } from "react";
import { useState } from "react";

import { TextLink } from "@/components/admin/text-link";
import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { useCan } from "@/features/auth/use-can";
import { EInvoiceSection } from "@/features/e-invoicing/components/e-invoice-section";
import { CreditNoteForm } from "@/features/invoices/components/credit-note-form";
import { InvoiceEmails } from "@/features/invoices/components/invoice-emails";
import { InvoiceHistory } from "@/features/invoices/components/invoice-history";
import { InvoiceLines } from "@/features/invoices/components/invoice-lines";
import { InvoiceRegularizationPanel } from "@/features/invoices/components/invoice-regularization-panel";
import {
  CancelMoneyForm,
  RefundForm,
  type CanceledMoney,
} from "@/features/invoices/components/money-forms";
import type { InvoiceStatus } from "@/features/invoices/types";
import {
  useGetInvoiceByIdQuery,
  useMarkInvoiceOverdueMutation,
  useMarkInvoicePaidMutation,
  useMarkInvoiceVoidMutation,
  useSendInvoiceEmailMutation,
} from "@/features/invoices/invoices-api";
import {
  getBalance,
  getRemainingAmount,
} from "@/features/invoices/remaining-amount";
import { OnlineRefundForm } from "@/features/online-payments/components/online-refund-form";
import { PaymentLink } from "@/features/online-payments/components/payment-link";
import { usePdfDownload } from "@/features/invoices/use-pdf-download";
import { CreatePaymentForm } from "@/features/payments/components/create-payment-form";
import { formatSubscriptionPricing } from "@/features/subscriptions/pricing";

const statusClassNameMap: Record<InvoiceStatus, string> = {
  ISSUED:
    "inline-flex rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-sm font-medium text-sky-700",
  PAID: "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700",
  VOID: "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600",
  OVERDUE:
    "inline-flex rounded-full border border-red-200 bg-red-50 px-3 py-1 text-sm font-medium text-red-700",
};

type InvoiceDetailsProps = {
  id: number;
};

export function InvoiceDetails({ id }: InvoiceDetailsProps) {
  const i18n = useI18n();
  const { formatDate, formatPeriod, formatMoney, getErrorMessage, t } = i18n;
  const can = useCan();
  const canManage = can("invoices.manage");
  const canContact = can("customers.contact");
  const canRecordMoney = can("payments.manage");
  const { showToast } = useToast();
  const { data, error, isLoading } = useGetInvoiceByIdQuery(id);
  const [actionMode, setActionMode] = useState<
    "paid" | "void" | "overdue" | null
  >(null);
  const [openForm, setOpenForm] = useState<
    "payment" | "credit" | "refund" | null
  >(null);
  const [canceledMoney, setCanceledMoney] = useState<CanceledMoney | null>(
    null,
  );
  const [refundedPaymentId, setRefundedPaymentId] = useState<number | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [markInvoicePaid, { isLoading: isMarkingPaid }] =
    useMarkInvoicePaidMutation();
  const [markInvoiceVoid, { isLoading: isVoiding }] =
    useMarkInvoiceVoidMutation();
  const [markInvoiceOverdue, { isLoading: isMarkingOverdue }] =
    useMarkInvoiceOverdueMutation();
  const { download, isLoading: isDownloadingPdf } = usePdfDownload();
  const [sendInvoiceEmail, { isLoading: isSendingEmail }] =
    useSendInvoiceEmailMutation();

  const isSubmittingAction = isMarkingPaid || isVoiding || isMarkingOverdue;

  async function handleSendInvoiceEmail() {
    try {
      const { provider, recipient, status } =
        await sendInvoiceEmail(id).unwrap();

      if (provider === "noop") {
        showToast(
          t("Email delivery is disabled on this server. Nothing was sent."),
          "error",
        );
      } else if (status === "SENT") {
        showToast(t("Invoice email sent to {recipient}.", { recipient }));
      } else if (status === "PENDING") {
        showToast(
          t(
            "The email to {recipient} could not be sent yet. It will be sent again automatically.",
            { recipient },
          ),
          "error",
        );
      } else {
        showToast(
          t("The email to {recipient} was refused.", { recipient }),
          "error",
        );
      }
    } catch (error) {
      showToast(
        getErrorMessage(error, t("Unable to send invoice email.")),
        "error",
      );
    }
  }

  function handleSaved(message: string) {
    setOpenForm(null);
    setCanceledMoney(null);
    setRefundedPaymentId(null);
    showToast(message);
  }

  async function handleInvoiceAction() {
    if (!actionMode) {
      return;
    }

    setErrorMessage(null);

    try {
      if (actionMode === "paid") {
        await markInvoicePaid(id).unwrap();
        showToast(t("Invoice marked as paid."));
      } else if (actionMode === "void") {
        await markInvoiceVoid(id).unwrap();
        showToast(t("Invoice voided, with a credit note."));
      } else {
        await markInvoiceOverdue(id).unwrap();
        showToast(t("Invoice marked as overdue."));
      }

      setActionMode(null);
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, t("Unable to update invoice status.")),
      );
    }
  }

  if (isLoading) {
    return (
      <StatePanel
        title={t("Invoice details")}
        message={t("Loading invoice...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        title={t("Invoice details")}
        message={t("Unable to load invoice.")}
      />
    );
  }

  if (!data) {
    return (
      <StatePanel
        title={t("Invoice details")}
        message={t("Invoice not found.")}
      />
    );
  }

  const refundedPayment = data.payments.find(
    (payment) => payment.id === refundedPaymentId,
  );
  const balance = getBalance(data);
  const isCreditable =
    canManage && data.status !== "VOID" && data.amountCredited < data.amountDue;
  const canMarkPaid =
    canRecordMoney && (data.status === "ISSUED" || data.status === "OVERDUE");
  const canRefund = canRecordMoney && balance < 0;
  const canVoid = canManage && data.status === "ISSUED";
  // The jobs do it each day: only for a company that does not run them.
  const canMarkOverdue =
    canManage && data.status === "ISSUED" && new Date(data.dueAt) < new Date();
  const showActions =
    canMarkPaid || canVoid || canMarkOverdue || isCreditable || canRefund;
  const { customer, subscription } = data;
  const customerLabel = `${customer.name} · ${customer.email}`;
  const subscriptionLabel = subscription
    ? t("Subscription #{id} · {name} · {subscription}", {
        id: subscription.id,
        name: subscription.plan.name,
        subscription: formatSubscriptionPricing(subscription, i18n),
      })
    : t("One-off invoice");
  const remainingAmount = getRemainingAmount(data);
  const amountDueLabel = formatMoney(data.amountDue, data.currency);
  const amountPaidLabel = formatMoney(data.amountPaid, data.currency);
  const remainingAmountLabel = formatMoney(remainingAmount, data.currency);
  const billingPeriodLabel = formatPeriod(data.periodStart, data.periodEnd);
  const dueDateLabel = formatDate(data.dueAt);

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            {t("Invoices")}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950">
              {data.invoiceNumber}
            </h2>
            <span className={statusClassNameMap[data.status]}>
              {t(data.status)}
            </span>
          </div>
          <p className="break-words text-base leading-7 text-slate-600">
            {customerLabel} · {subscriptionLabel} · {amountDueLabel}
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
          <div className="space-y-6">
            <DetailSection
              description={t("Customer, subscription, and invoice identity.")}
              title={t("Invoice overview")}
            >
              <DetailItem
                label={t("Invoice number")}
                value={data.invoiceNumber}
              />
              <DetailItem
                label={t("Customer")}
                value={
                  <TextLink href={`/customers/${data.customerId}`}>
                    {customerLabel}
                  </TextLink>
                }
              />
              <DetailItem
                label={t("Subscription")}
                value={
                  subscription ? (
                    <TextLink href={`/subscriptions/${subscription.id}`}>
                      {subscriptionLabel}
                    </TextLink>
                  ) : (
                    t("None: one-off invoice")
                  )
                }
              />
              <DetailItem
                label={
                  subscription ? t("Billing period") : t("Date of the service")
                }
                value={billingPeriodLabel}
              />
              <DetailItem
                label={t("Issued")}
                value={formatDate(data.issuedAt)}
              />
            </DetailSection>

            <DetailSection
              description={t("Collection position for this invoice.")}
              title={t("Payment position")}
            >
              <DetailItem label={t("Invoice total")} value={amountDueLabel} />
              {data.amountCredited > 0 ? (
                <DetailItem
                  label={t("Amount credited")}
                  value={formatMoney(data.amountCredited, data.currency)}
                />
              ) : null}
              <DetailItem label={t("Amount paid")} value={amountPaidLabel} />
              <DetailItem
                label={t("Remaining amount")}
                value={remainingAmountLabel}
              />
              {balance < 0 ? (
                <DetailItem
                  label={t("To give back to the customer")}
                  value={formatMoney(-balance, data.currency)}
                />
              ) : null}
              <DetailItem label={t("Due date")} value={dueDateLabel} />
            </DetailSection>

            <InvoiceLines invoice={data} />

            <InvoiceHistory
              canMutateBilling={canRecordMoney}
              invoice={data}
              onCancel={setCanceledMoney}
              onRefund={setRefundedPaymentId}
            />
          </div>

          <aside className="space-y-6">
            <InvoiceRegularizationPanel
              canMutateBilling={canManage}
              invoice={data}
            />

            <DetailSection
              description={t("Current invoice state and lifecycle timestamps.")}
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
              {data.paidAt ? (
                <DetailItem
                  label={t("Paid at")}
                  value={formatDate(data.paidAt)}
                />
              ) : null}
              {data.voidedAt ? (
                <DetailItem
                  label={t("Voided at")}
                  value={formatDate(data.voidedAt)}
                />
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

            <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
              <div className="space-y-2">
                <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                  {t("Invoice document")}
                </h3>
                <p className="text-sm leading-6 text-slate-600">
                  {t("The PDF is kept as it was issued.")}
                </p>
              </div>

              <div className="mt-5 flex flex-col gap-3">
                <button
                  className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isDownloadingPdf}
                  onClick={() =>
                    download(`/invoices/${id}/pdf`, data.invoiceNumber)
                  }
                  type="button"
                >
                  {isDownloadingPdf ? t("Downloading...") : t("Download PDF")}
                </button>
                {canContact ? (
                  <button
                    className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={isSendingEmail}
                    onClick={handleSendInvoiceEmail}
                    type="button"
                  >
                    {isSendingEmail ? t("Sending...") : t("Send invoice email")}
                  </button>
                ) : null}
              </div>
              {canContact ? <PaymentLink invoice={data} /> : null}
              {canContact ? <InvoiceEmails invoiceId={id} /> : null}
            </section>

            <EInvoiceSection canMutateBilling={canManage} invoice={data} />

            {canManage || canRecordMoney ? (
              <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                    {t("Invoice operations")}
                  </h3>
                  <p className="text-sm leading-6 text-slate-600">
                    {t(
                      "An issued invoice never changes: a credit note corrects it.",
                    )}
                  </p>
                </div>

                {errorMessage ? (
                  <p className="mt-5 text-sm text-red-600" role="alert">
                    {errorMessage}
                  </p>
                ) : null}

                {actionMode ? (
                  <div className="mt-5">
                    <p className="text-sm leading-6 text-slate-600">
                      {actionMode === "paid"
                        ? t(
                            "This records a payment of {remainingAmountLabel}, received today.",
                            { remainingAmountLabel },
                          )
                        : actionMode === "void"
                          ? t(
                              "This creates a credit note for the whole invoice. It cannot be undone.",
                            )
                          : t(
                              "This will move the invoice to overdue if the backend considers it past due.",
                            )}
                    </p>

                    <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                      <button
                        className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={handleInvoiceAction}
                        type="button"
                      >
                        {isSubmittingAction ? t("Saving...") : t("Confirm")}
                      </button>

                      <button
                        className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={() => setActionMode(null)}
                        type="button"
                      >
                        {t("Cancel")}
                      </button>
                    </div>
                  </div>
                ) : showActions ? (
                  <div className="mt-5 flex flex-col gap-3">
                    {canMarkPaid ? (
                      <OperationButton onClick={() => setOpenForm("payment")}>
                        {t("Record payment")}
                      </OperationButton>
                    ) : null}
                    {canRefund ? (
                      <OperationButton onClick={() => setOpenForm("refund")}>
                        {t("Record refund")}
                      </OperationButton>
                    ) : null}
                    {isCreditable ? (
                      <OperationButton onClick={() => setOpenForm("credit")}>
                        {t("Create credit note")}
                      </OperationButton>
                    ) : null}
                    {canMarkPaid ? (
                      <button
                        className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={() => setActionMode("paid")}
                        type="button"
                      >
                        {t("Mark paid")}
                      </button>
                    ) : null}

                    {canVoid ? (
                      <button
                        className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={() => setActionMode("void")}
                        type="button"
                      >
                        {t("Void")}
                      </button>
                    ) : null}

                    {canMarkOverdue ? (
                      <button
                        className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={() => setActionMode("overdue")}
                        type="button"
                      >
                        {t("Mark overdue")}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-5 text-sm leading-6 text-slate-600">
                    {t(
                      "No invoice operations are currently available for this status.",
                    )}
                  </p>
                )}
              </section>
            ) : null}
          </aside>
        </div>
      </section>

      <AdminDrawer
        isOpen={openForm !== null}
        onClose={() => setOpenForm(null)}
        title={
          openForm === "payment"
            ? t("Record payment")
            : openForm === "refund"
              ? t("Record refund")
              : t("Create credit note")
        }
      >
        {openForm === "payment" ? (
          <CreatePaymentForm
            initialInvoice={data}
            onCreated={() => handleSaved(t("Payment recorded."))}
          />
        ) : openForm === "refund" ? (
          <RefundForm invoice={data} onSaved={handleSaved} />
        ) : (
          <CreditNoteForm invoice={data} onSaved={handleSaved} />
        )}
      </AdminDrawer>

      {refundedPayment ? (
        <AdminDrawer
          isOpen
          onClose={() => setRefundedPaymentId(null)}
          title={t("Refund online")}
        >
          <OnlineRefundForm
            invoice={data}
            onSaved={handleSaved}
            payment={refundedPayment}
          />
        </AdminDrawer>
      ) : null}

      {canceledMoney ? (
        <AdminDrawer
          isOpen
          onClose={() => setCanceledMoney(null)}
          title={
            canceledMoney.type === "payment"
              ? t("Cancel a payment")
              : t("Cancel a refund")
          }
        >
          <CancelMoneyForm
            invoice={data}
            money={canceledMoney}
            onSaved={handleSaved}
          />
        </AdminDrawer>
      ) : null}
    </main>
  );
}

function OperationButton({
  children,
  onClick,
}: {
  children: string;
  onClick: () => void;
}) {
  return (
    <button
      className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-800 transition hover:border-slate-300 hover:bg-slate-50"
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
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
            {t("Invoices")}
          </p>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950">
            {title}
          </h2>
          <p className="text-base leading-7 text-slate-600">{message}</p>
        </div>
      </section>
    </main>
  );
}
