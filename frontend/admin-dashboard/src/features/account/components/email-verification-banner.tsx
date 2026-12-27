"use client";

import { useToast } from "@/components/admin/toast-provider";
import {
  useGetAccountQuery,
  useResendVerificationMutation,
} from "@/features/account/account-api";
import { getErrorMessage } from "@/lib/api-error";

export function EmailVerificationBanner() {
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
      showToast(`Email sent to ${address}.`);
    } catch (error) {
      showToast(getErrorMessage(error, "Unable to send the email."), "error");
    }
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-[1.5rem] border border-amber-200 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
      role="status"
    >
      <p className="min-w-0 break-words text-sm leading-6 text-amber-950">
        Open the link sent to <strong>{address}</strong> to confirm this address.
        {account.isEmailVerified
          ? ""
          : " Until then, you cannot invite people or send invoices by email."}
      </p>
      <button
        className="shrink-0 rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-medium text-amber-900 transition hover:bg-amber-100 disabled:opacity-60"
        disabled={isLoading}
        onClick={handleResend}
        type="button"
      >
        {isLoading ? "Sending..." : "Send it again"}
      </button>
    </div>
  );
}
