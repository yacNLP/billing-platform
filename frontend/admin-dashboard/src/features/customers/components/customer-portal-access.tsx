"use client";

import { useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { CopyField } from "@/components/admin/copy-field";
import { useToast } from "@/components/admin/toast-provider";
import {
  useGetPortalAccessQuery,
  useRemovePortalAccessMutation,
  useSendPortalAccessMutation,
} from "@/features/customers/customers-api";
import type { Customer } from "@/features/customers/types";
import { useI18n } from "@/i18n/i18n";

const buttonClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

/** Lets an admin send, or remove, the access of a customer to the portal. */
export function CustomerPortalAccess({ customer }: { customer: Customer }) {
  const { formatDate, getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const { data: access } = useGetPortalAccessQuery(customer.id);
  const [send, { isLoading: isSending }] = useSendPortalAccessMutation();
  const [remove, { isLoading: isRemoving }] = useRemovePortalAccessMutation();
  const [link, setLink] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  if (!access || customer.anonymizedAt) {
    return null;
  }

  async function run(action: () => Promise<string>) {
    try {
      showToast(await action());
    } catch (error) {
      showToast(getErrorMessage(error, t("Try again in a moment.")), "error");
    }
  }

  const handleSend = () =>
    run(async () => {
      const { recipient, url } = await send(customer.id).unwrap();
      setLink(url);
      return url
        ? t("Link created.")
        : t("Link sent to {email}.", { email: recipient });
    });
  const handleRemove = () =>
    run(async () => {
      await remove(customer.id).unwrap();
      setLink(null);
      setIsConfirming(false);
      return t("Access removed.");
    });
  const [latest] = access.sessions;

  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <h3 className="text-xl font-semibold tracking-tight text-slate-950">
        {t("Customer portal")}
      </h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        {access.isBlocked
          ? t("This customer has no access. Sending a link gives it back.")
          : latest
            ? t("Signed in since {date}.", {
                date: formatDate(latest.createdAt),
              })
            : t("Not signed in. They can ask for a link with their email.")}
      </p>
      {link ? (
        <div className="mt-5 space-y-3">
          <p className="text-sm leading-6 text-slate-600">
            {t(
              "This server sends no email: give this link to the customer yourself. It works once, for 7 days, and is shown only now.",
            )}
          </p>
          <CopyField label={t("Link to the portal")} value={link} />
        </div>
      ) : null}
      {isConfirming ? (
        <div className="mt-5">
          <ConfirmActionPanel
            confirmLabel={t("Remove the access")}
            isLoading={isRemoving}
            message={t(
              "They are signed out at once, and cannot ask for a link any more.",
            )}
            onCancel={() => setIsConfirming(false)}
            onConfirm={handleRemove}
            title={t("Remove the access to the portal?")}
          />
        </div>
      ) : (
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            className={buttonClassName}
            disabled={isSending}
            onClick={handleSend}
            type="button"
          >
            {t("Send a link")}
          </button>
          {access.isBlocked ? null : (
            <button
              className={buttonClassName}
              onClick={() => setIsConfirming(true)}
              type="button"
            >
              {t("Remove the access")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
