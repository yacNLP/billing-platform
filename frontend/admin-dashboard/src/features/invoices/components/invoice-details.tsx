"use client";

import type { ReactNode } from "react";
import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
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
import { getBalance, getRemainingAmount } from "@/features/invoices/remaining-amount";
import { usePdfDownload } from "@/features/invoices/use-pdf-download";
import { CreatePaymentForm } from "@/features/payments/components/create-payment-form";
import { useAppSelector } from "@/store/hooks";
import { formatSubscriptionPricing } from "@/features/subscriptions/pricing";
import { getErrorMessage } from "@/lib/api-error";
import { formatMoney } from "@/lib/money";

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
});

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
  const canMutateBilling = useAppSelector(selectCanMutateBilling);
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
          "Email delivery is disabled on this server. Nothing was sent.",
          "error",
        );
      } else if (status === "SENT") {
        showToast(`Invoice email sent to ${recipient}.`);
      } else if (status === "PENDING") {
        showToast(
          `The email to ${recipient} could not be sent yet. It will be sent again automatically.`,
          "error",
        );
      } else {
        showToast(`The email to ${recipient} was refused.`, "error");
      }
    } catch (error) {
      showToast(
        getErrorMessage(error, "Unable to send invoice email."),
        "error",
      );
    }
  }

  function handleSaved(message: string) {
    setOpenForm(null);
    setCanceledMoney(null);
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
        showToast("Invoice marked as paid.");
      } else if (actionMode === "void") {
        await markInvoiceVoid(id).unwrap();
        showToast("Invoice voided, with a credit note.");
      } else {
        await markInvoiceOverdue(id).unwrap();
        showToast("Invoice marked as overdue.");
      }

      setActionMode(null);
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, "Unable to update invoice status."),
      );
    }
  }

  if (isLoading) {
    return <StatePanel title="Invoice details" message="Loading invoice..." />;
  }

  if (error) {
    return (
      <StatePanel title="Invoice details" message="Unable to load invoice." />
    );
  }

  if (!data) {
    return <StatePanel title="Invoice details" message="Invoice not found." />;
  }

  const balance = getBalance(data);
  const isCreditable = data.status !== "VOID" && data.amountCredited < data.amountDue;
  const canMarkPaid = data.status === "ISSUED" || data.status === "OVERDUE";
  const canVoid = data.status === "ISSUED";
  const canMarkOverdue = data.status === "ISSUED";
  const showActions =
    canMarkPaid || canVoid || canMarkOverdue || isCreditable || balance < 0;
  const { customer, subscription } = data;
  const customerLabel = `${customer.name} · ${customer.email}`;
  const subscriptionLabel = `Subscription #${subscription.id} · ${subscription.plan.name} · ${formatSubscriptionPricing(subscription)}`;
  const remainingAmount = getRemainingAmount(data);
  const amountDueLabel = formatMoney(data.amountDue, data.currency);
  const amountPaidLabel = formatMoney(data.amountPaid, data.currency);
  const remainingAmountLabel = formatMoney(remainingAmount, data.currency);
  const periodStartLabel = dateFormatter.format(new Date(data.periodStart));
  const periodEndLabel = dateFormatter.format(new Date(data.periodEnd));
  const billingPeriodLabel = `${periodStartLabel} → ${periodEndLabel}`;
  const dueDateLabel = dateFormatter.format(new Date(data.dueAt));

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            Invoices
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
              {data.invoiceNumber}
            </h2>
            <span className={statusClassNameMap[data.status]}>
              {data.status}
            </span>
          </div>
          <p className="text-base leading-7 text-slate-600">
            {customerLabel} · {subscriptionLabel} · {amountDueLabel}
          </p>
        </div>

        <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
          <div className="space-y-6">
            <DetailSection
              description="Customer, subscription, and invoice identity."
              title="Invoice overview"
            >
              <DetailItem label="Invoice number" value={data.invoiceNumber} />
              <DetailItem label="Customer" value={customerLabel} />
              <DetailItem label="Subscription" value={subscriptionLabel} />
              <DetailItem label="Billing period" value={billingPeriodLabel} />
              <DetailItem
                label="Issued"
                value={dateFormatter.format(new Date(data.issuedAt))}
              />
            </DetailSection>

            <DetailSection
              description="Collection position for this invoice."
              title="Payment position"
            >
              <DetailItem label="Amount due" value={amountDueLabel} />
              {data.amountCredited > 0 ? (
                <DetailItem
                  label="Amount credited"
                  value={formatMoney(data.amountCredited, data.currency)}
                />
              ) : null}
              <DetailItem label="Amount paid" value={amountPaidLabel} />
              <DetailItem
                label="Remaining amount"
                value={remainingAmountLabel}
              />
              {balance < 0 ? (
                <DetailItem
                  label="To give back to the customer"
                  value={formatMoney(-balance, data.currency)}
                />
              ) : null}
              <DetailItem label="Due date" value={dueDateLabel} />
            </DetailSection>

            <InvoiceLines invoice={data} />

            <InvoiceHistory
              canMutateBilling={canMutateBilling}
              invoice={data}
              onCancel={setCanceledMoney}
            />
          </div>

          <aside className="space-y-6">
            <InvoiceRegularizationPanel
              canMutateBilling={canMutateBilling}
              invoice={data}
            />

            <DetailSection
              description="Current invoice state and lifecycle timestamps."
              title="Status & lifecycle"
            >
              <DetailItem
                label="Current status"
                value={
                  <span className={statusClassNameMap[data.status]}>
                    {data.status}
                  </span>
                }
              />
              {data.paidAt ? (
                <DetailItem
                  label="Paid at"
                  value={dateFormatter.format(new Date(data.paidAt))}
                />
              ) : null}
              {data.voidedAt ? (
                <DetailItem
                  label="Voided at"
                  value={dateFormatter.format(new Date(data.voidedAt))}
                />
              ) : null}
              <DetailItem
                label="Created"
                value={dateFormatter.format(new Date(data.createdAt))}
              />
              <DetailItem
                label="Updated"
                value={dateFormatter.format(new Date(data.updatedAt))}
              />
            </DetailSection>

            <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
              <div className="space-y-2">
                <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                  Invoice document
                </h3>
                <p className="text-sm leading-6 text-slate-600">
                  The PDF is kept as it was issued.
                </p>
              </div>

              <div className="mt-5 flex flex-col gap-3">
                <button
                  className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isDownloadingPdf}
                  onClick={() => download(`/invoices/${id}/pdf`, data.invoiceNumber)}
                  type="button"
                >
                  {isDownloadingPdf ? "Downloading..." : "Download PDF"}
                </button>
                {canMutateBilling ? (
                  <button
                    className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={isSendingEmail}
                    onClick={handleSendInvoiceEmail}
                    type="button"
                  >
                    {isSendingEmail ? "Sending..." : "Send invoice email"}
                  </button>
                ) : null}
              </div>
              {canMutateBilling ? <InvoiceEmails invoiceId={id} /> : null}
            </section>

            {canMutateBilling ? (
              <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                    Invoice operations
                  </h3>
                  <p className="text-sm leading-6 text-slate-600">
                    An issued invoice never changes: a credit note corrects it.
                  </p>
                </div>

                {errorMessage ? (
                  <p className="mt-5 text-sm text-red-600" role="alert">
                    {errorMessage}
                  </p>
                ) : null}

                {canMutateBilling && actionMode ? (
                  <div className="mt-5">
                    <p className="text-sm leading-6 text-slate-600">
                      {actionMode === "paid"
                        ? `This records a payment of ${remainingAmountLabel}, received today.`
                        : actionMode === "void"
                          ? "This creates a credit note for the whole invoice. It cannot be undone."
                          : "This will move the invoice to overdue if the backend considers it past due."}
                    </p>

                    <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                      <button
                        className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={handleInvoiceAction}
                        type="button"
                      >
                        {isSubmittingAction ? "Saving..." : "Confirm"}
                      </button>

                      <button
                        className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={() => setActionMode(null)}
                        type="button"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : showActions ? (
                  <div className="mt-5 flex flex-col gap-3">
                    {canMarkPaid ? (
                      <OperationButton onClick={() => setOpenForm("payment")}>
                        Record payment
                      </OperationButton>
                    ) : null}
                    {balance < 0 ? (
                      <OperationButton onClick={() => setOpenForm("refund")}>
                        Record refund
                      </OperationButton>
                    ) : null}
                    {isCreditable ? (
                      <OperationButton onClick={() => setOpenForm("credit")}>
                        Create credit note
                      </OperationButton>
                    ) : null}
                    {canMarkPaid ? (
                      <button
                        className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={() => setActionMode("paid")}
                        type="button"
                      >
                        Mark paid
                      </button>
                    ) : null}

                    {canVoid ? (
                      <button
                        className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={() => setActionMode("void")}
                        type="button"
                      >
                        Void
                      </button>
                    ) : null}

                    {canMarkOverdue ? (
                      <button
                        className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isSubmittingAction}
                        onClick={() => setActionMode("overdue")}
                        type="button"
                      >
                        Mark overdue
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-5 text-sm leading-6 text-slate-600">
                    No invoice operations are currently available for this
                    status.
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
            ? "Record payment"
            : openForm === "refund"
              ? "Record refund"
              : "Create credit note"
        }
      >
        {openForm === "payment" ? (
          <CreatePaymentForm
            initialInvoice={data}
            onCreated={() => handleSaved("Payment recorded.")}
          />
        ) : openForm === "refund" ? (
          <RefundForm invoice={data} onSaved={handleSaved} />
        ) : (
          <CreditNoteForm invoice={data} onSaved={handleSaved} />
        )}
      </AdminDrawer>

      {canceledMoney ? (
        <AdminDrawer
          isOpen
          onClose={() => setCanceledMoney(null)}
          title={
            canceledMoney.type === "payment"
              ? "Cancel a payment"
              : "Cancel a refund"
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
      <dt className="text-sm font-medium text-slate-500">{label}</dt>
      <dd className="text-sm font-semibold text-slate-950 sm:text-right">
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
  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            Invoices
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
