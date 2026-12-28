"use client";

import type { FormEvent } from "react";
import { useState } from "react";

import { resolutionLabels } from "@/features/invoices/regularization-labels";
import { useI18n } from "@/i18n/i18n";
import { useToast } from "@/components/admin/toast-provider";
import {
  useGetInvoiceRegularizationsQuery,
  useResolveInvoiceRegularizationMutation,
} from "@/features/invoices/invoices-api";
import type {
  Invoice,
  RegularizationResolution,
} from "@/features/invoices/types";

type InvoiceRegularizationPanelProps = {
  canMutateBilling: boolean;
  invoice: Invoice;
};

/** Shown for an invoice issued for a period that turned out to be suspended. */
export function InvoiceRegularizationPanel({
  canMutateBilling,
  invoice,
}: InvoiceRegularizationPanelProps) {
  const { formatDateTime, getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const { data } = useGetInvoiceRegularizationsQuery(invoice.id);
  const [resolve, { isLoading }] = useResolveInvoiceRegularizationMutation();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!data || data.length === 0) {
    return null;
  }

  const isPending = data.some(({ resolution }) => resolution === null);
  const isUnpaid =
    (invoice.status === "ISSUED" || invoice.status === "OVERDUE") &&
    invoice.amountPaid === 0;
  const resolutions: RegularizationResolution[] = [
    "KEPT_DUE",
    ...(isUnpaid ? (["VOIDED"] as const) : []),
    ...(invoice.status === "PAID" ? (["HANDLED_EXTERNALLY"] as const) : []),
  ];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    const formData = new FormData(event.currentTarget);

    try {
      await resolve({
        id: invoice.id,
        resolution: formData.get("resolution") as RegularizationResolution,
        note: String(formData.get("note")).trim(),
      }).unwrap();
      showToast(t("Decision recorded."));
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, t("Unable to record the decision.")),
      );
    }
  }

  return (
    <section className="rounded-[1.5rem] border border-violet-200 bg-violet-50 p-4 sm:p-6">
      <h3 className="text-xl font-semibold tracking-tight text-violet-950">
        {t("Regularization")}
      </h3>
      <p className="mt-2 text-sm leading-6 text-violet-900">
        {t(
          "This invoice covers a period that starts while the service of subscription #{subscriptionId} was suspended.",
          { subscriptionId: data[0].suspension.subscriptionId },
        )}
      </p>

      <ul className="mt-4 space-y-2 text-sm text-violet-950">
        {data.map((item) => (
          <li key={item.id}>
            <p className="font-semibold">
              {t("Suspended {suspendedAt} ·", {
                suspendedAt: formatDateTime(item.suspension.suspendedAt),
              })}{" "}
              {item.resolution
                ? t(resolutionLabels[item.resolution])
                : t("Waiting for a decision")}
            </p>
            {item.note ? <p>{item.note}</p> : null}
          </li>
        ))}
      </ul>

      {isPending && canMutateBilling ? (
        <form className="mt-4 space-y-3" onSubmit={handleSubmit}>
          <fieldset className="space-y-2 text-sm text-violet-950">
            <legend className="font-medium">{t("Decision")}</legend>
            {resolutions.map((resolution) => (
              <label className="flex items-center gap-3" key={resolution}>
                <input
                  disabled={isLoading}
                  name="resolution"
                  required
                  type="radio"
                  value={resolution}
                />
                {t(resolutionLabels[resolution])}
              </label>
            ))}
          </fieldset>
          <label className="block space-y-1.5 text-sm font-medium text-violet-950">
            <span>{t("Reason, kept in the history")}</span>
            <textarea
              className="w-full rounded-xl border border-violet-200 bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-violet-400"
              disabled={isLoading}
              maxLength={1000}
              name="note"
              required
              rows={2}
            />
          </label>
          {errorMessage ? (
            <p className="text-sm text-red-700" role="alert">
              {errorMessage}
            </p>
          ) : null}
          <button
            className="rounded-xl bg-violet-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isLoading}
            type="submit"
          >
            {isLoading ? t("Saving...") : t("Record decision")}
          </button>
        </form>
      ) : null}
    </section>
  );
}
