"use client";

import { useI18n } from "@/i18n/i18n";
import { useToast } from "@/components/admin/toast-provider";
import {
  useGetAccountQuery,
  useResendVerificationMutation,
} from "@/features/account/account-api";

export function EmailVerificationBanner() {
  const { getErrorMessage, t } = useI18n();
  const { data: account } = useGetAccountQuery();
  const [resend, { isLoading }] = useResendVerificationMutation();
  const { showToast } = useToast();

  if (
    !account?.areEmailsEnabled ||
    (account.isEmailVerified && !account.pendingEmail)
  ) {
    return null;
  }

  const address = account.pendingEmail ?? account.email;

  async function handleResend() {
    try {
      await resend().unwrap();
      showToast(t("Email sent to {address}.", { address }));
    } catch (error) {
      showToast(
        getErrorMessage(error, t("Unable to send the email.")),
        "error",
      );
    }
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-[1.5rem] border border-amber-200 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
      role="status"
    >
      <p className="min-w-0 break-words text-sm leading-6 text-amber-950">
        {t("Open the link sent to")} <strong>{address}</strong>{" "}
        {t("to confirm this address.")}{" "}
        {account.isEmailVerified
          ? ""
          : t(
              "Until then, you cannot invite people or send invoices by email.",
            )}
      </p>
      <button
        className="shrink-0 rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-medium text-amber-900 transition hover:bg-amber-100 disabled:opacity-60"
        disabled={isLoading}
        onClick={handleResend}
        type="button"
      >
        {isLoading ? t("Sending...") : t("Send it again")}
      </button>
    </div>
  );
}
