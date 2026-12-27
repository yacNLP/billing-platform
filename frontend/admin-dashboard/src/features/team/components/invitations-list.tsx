"use client";

import { useState } from "react";

import { useToast } from "@/components/admin/toast-provider";
import {
  useGetInvitationsQuery,
  useResendInvitationMutation,
  useRevokeInvitationMutation,
} from "@/features/team/team-api";
import type { Invitation, SentInvitation } from "@/features/team/types";
import { getErrorMessage } from "@/lib/api-error";
import { formatDate } from "@/lib/formatters";

type InvitationsListProps = {
  onSent: (invitation: SentInvitation) => void;
};

export function InvitationsList({ onSent }: InvitationsListProps) {
  const { data: invitations = [], isError } = useGetInvitationsQuery();

  if (isError) {
    return (
      <p className="text-sm text-red-700">Unable to load the invitations.</p>
    );
  }

  if (invitations.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="invitations-title"
      className="mt-6 rounded-[1.5rem] border border-[var(--color-border)] bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)]"
    >
      <h3
        className="text-lg font-semibold text-slate-950"
        id="invitations-title"
      >
        Pending invitations
      </h3>
      <ul className="mt-2 divide-y divide-[var(--color-border)]">
        {invitations.map((invitation) => (
          <InvitationRow
            invitation={invitation}
            key={invitation.id}
            onSent={onSent}
          />
        ))}
      </ul>
    </section>
  );
}

function InvitationRow({
  invitation,
  onSent,
}: InvitationsListProps & { invitation: Invitation }) {
  const { email, expiresAt, id, isExpired, role } = invitation;
  const { showToast } = useToast();
  const [isConfirming, setIsConfirming] = useState(false);
  const [resend, { isLoading: isResending }] = useResendInvitationMutation();
  const [revoke, { isLoading: isRevoking }] = useRevokeInvitationMutation();
  const isBusy = isResending || isRevoking;

  async function handleResend() {
    try {
      onSent(await resend(id).unwrap());
    } catch (error) {
      showToast(
        getErrorMessage(error, "Unable to send the invitation again."),
        "error",
      );
    }
  }

  async function handleRevoke() {
    try {
      await revoke(id).unwrap();
      showToast("Invitation revoked.");
    } catch (error) {
      showToast(
        getErrorMessage(error, "Unable to revoke the invitation."),
        "error",
      );
    }
  }

  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-950">{email}</p>
        <p className={`text-sm ${isExpired ? "text-red-700" : "text-slate-600"}`}>
          {role} · {isExpired ? "Expired on" : "Valid until"}{" "}
          {formatDate(expiresAt)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {isConfirming ? (
          <>
            <span className="text-sm text-slate-700">Revoke it?</span>
            <button
              className="rounded-xl bg-red-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-800 disabled:opacity-60"
              disabled={isBusy}
              onClick={handleRevoke}
              type="button"
            >
              Confirm
            </button>
            <button
              className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              onClick={() => setIsConfirming(false)}
              type="button"
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button
              className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              disabled={isBusy}
              onClick={handleResend}
              type="button"
            >
              {isResending ? "Sending..." : "Send again"}
            </button>
            <button
              className="rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-60"
              disabled={isBusy}
              onClick={() => setIsConfirming(true)}
              type="button"
            >
              Revoke
            </button>
          </>
        )}
      </div>
    </li>
  );
}
