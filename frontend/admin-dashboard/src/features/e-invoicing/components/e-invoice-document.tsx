"use client";

import { useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { useToast } from "@/components/admin/toast-provider";
import { MissingItems } from "@/features/e-invoicing/components/missing-items";
import {
  useDownloadEInvoiceMutation,
  useGetEInvoiceQuery,
  useRetryEInvoicePaymentsMutation,
  useSendEInvoiceMutation,
} from "@/features/e-invoicing/e-invoicing-api";
import {
  flowStatusLabels,
  getStatusLabel,
  getStatusTone,
  isCanceled,
  type Tone,
} from "@/features/e-invoicing/labels";
import type { EInvoice, EInvoiceRef } from "@/features/e-invoicing/types";
import { useI18n } from "@/i18n/i18n";
import { saveFile } from "@/store/api/file-response";

const toneClassNames: Record<Tone, string> = {
  neutral: "border-sky-200 bg-sky-50 text-sky-700",
  good: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  bad: "border-red-200 bg-red-50 text-red-700",
};
const buttonClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

type EInvoiceDocumentProps = EInvoiceRef & {
  canMutateBilling: boolean;
  number: string;
};

/** The electronic life of an invoice or of a credit note. */
export function EInvoiceDocument({
  canMutateBilling,
  id,
  kind,
  number,
}: EInvoiceDocumentProps) {
  const { formatDateTime, getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const { data } = useGetEInvoiceQuery({ kind, id });
  const [send, { isLoading: isSending }] = useSendEInvoiceMutation();
  const [retryPayments, { isLoading: isRetrying }] =
    useRetryEInvoicePaymentsMutation();
  const [downloadXml, { isLoading: isDownloading }] =
    useDownloadEInvoiceMutation();
  const [isConfirming, setIsConfirming] = useState(false);

  if (!data) {
    return null;
  }

  const { events, missing, payments, sending } = data;
  const failedPayments = payments.filter(({ status }) => status === "FAILED");

  async function run(action: () => Promise<void>) {
    try {
      await action();
    } catch (error) {
      showToast(
        getErrorMessage(error, t("The platform does not answer.")),
        "error",
      );
    }
  }

  function handleSend() {
    return run(async () => {
      const { sending: result } = await send({ kind, id }).unwrap();
      setIsConfirming(false);

      if (result?.status === "FAILED") {
        showToast(t("The platform did not accept this document."), "error");
      } else if (result?.status === "QUEUED") {
        showToast(
          t("The platform does not answer. It is sent again automatically."),
          "error",
        );
      } else {
        showToast(t("{number} sent to the platform.", { number }));
      }
    });
  }

  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-slate-950">{number}</p>
        <StatusBadge eInvoice={data} />
      </div>

      {missing.length > 0 && !sending ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-sm font-medium text-amber-900">
            {t("It cannot be an electronic invoice. What prevents it:")}
          </p>
          <MissingItems items={missing} />
        </div>
      ) : null}

      {sending?.error ? (
        <p className="mt-2 whitespace-pre-line break-words text-sm text-red-700">
          {sending.nextAttemptAt
            ? t("The platform does not answer. Next attempt: {date}.", {
                date: formatDateTime(sending.nextAttemptAt),
              })
            : t("Answer of the platform: {error}", { error: sending.error })}
        </p>
      ) : null}

      {isCanceled(data) ? (
        <p className="mt-2 text-sm leading-6 text-red-700">
          {kind === "invoices"
            ? t(
                "This invoice was not accepted. Credit it in full (the credit note stays in your company), then issue a new one.",
              )
            : t("This credit note was not accepted: ask your accountant.")}
        </p>
      ) : null}

      {events.length > 0 ? (
        <ol className="mt-3 space-y-2 border-l-2 border-[var(--color-border)] pl-4">
          {events.map(({ code, id: eventId, occurredAt, reasons }) => (
            <li className="text-sm" key={eventId}>
              <span className="font-medium text-slate-900">
                <StatusName code={code} />
              </span>{" "}
              <span className="text-slate-600">
                {formatDateTime(occurredAt)}
              </span>
              {reasons.map((reason, index) => (
                <span className="block text-slate-700" key={index}>
                  {[reason.text ?? reason.code, reason.action]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              ))}
            </li>
          ))}
        </ol>
      ) : null}

      {payments.length > 0 ? (
        <p
          className={`mt-3 text-sm ${failedPayments.length > 0 ? "text-red-700" : "text-slate-600"}`}
        >
          {failedPayments.length > 0
            ? t("Payments that the platform did not accept: {count}. {error}", {
                count: failedPayments.length,
                error: failedPayments[0].error ?? "",
              })
            : t("Payments told to the platform for the VAT: {count}.", {
                count: payments.length,
              })}
        </p>
      ) : null}

      {isConfirming ? (
        <div className="mt-4">
          <ConfirmActionPanel
            confirmLabel={t("Send")}
            isLoading={isSending}
            message={t(
              "The platform delivers it to the customer and to the tax office. It cannot be taken back: only a credit note corrects it.",
            )}
            onCancel={() => setIsConfirming(false)}
            onConfirm={handleSend}
            title={t("Send {number} to the platform?", { number })}
          />
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-3">
          {canMutateBilling && data.canSend ? (
            <button
              className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
              onClick={() => setIsConfirming(true)}
              type="button"
            >
              {sending ? t("Send again") : t("Send to the platform")}
            </button>
          ) : null}
          {canMutateBilling && failedPayments.length > 0 ? (
            <button
              className={buttonClassName}
              disabled={isRetrying}
              onClick={() =>
                run(async () => {
                  await retryPayments(id).unwrap();
                })
              }
              type="button"
            >
              {isRetrying ? t("Sending...") : t("Send the payments again")}
            </button>
          ) : null}
          {missing.length === 0 || sending ? (
            <button
              aria-label={t("Download the XML file of {number}", { number })}
              className={buttonClassName}
              disabled={isDownloading}
              onClick={() =>
                run(async () => {
                  saveFile(
                    await downloadXml({ kind, id }).unwrap(),
                    `${number}.xml`,
                  );
                })
              }
              type="button"
            >
              {isDownloading ? t("Downloading...") : t("Download XML")}
            </button>
          ) : null}
        </div>
      )}
    </li>
  );
}

function StatusBadge({ eInvoice }: { eInvoice: EInvoice }) {
  const { t } = useI18n();
  const { sending, statusCode } = eInvoice;

  if (statusCode === null && !sending) {
    return (
      <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
        {t("Not sent")}
      </span>
    );
  }

  const tone =
    statusCode !== null
      ? getStatusTone(statusCode)
      : sending?.status === "FAILED"
        ? "bad"
        : "neutral";

  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${toneClassNames[tone]}`}
    >
      {statusCode !== null ? (
        <StatusName code={statusCode} />
      ) : (
        t(flowStatusLabels[sending!.status])
      )}
    </span>
  );
}

function StatusName({ code }: { code: number }) {
  const { t } = useI18n();
  const label = getStatusLabel(code);

  return <>{label ? t(label) : t("Status {code}", { code })}</>;
}
