"use client";

import { useState } from "react";

import { useToast } from "@/components/admin/toast-provider";
import {
  useGetSessionsQuery,
  useRevokeOtherSessionsMutation,
  useRevokeSessionMutation,
} from "@/features/account/account-api";
import { describeBrowser } from "@/features/account/browser-name";
import { getErrorMessage } from "@/lib/api-error";
import { formatDateTime } from "@/lib/formatters";

const BUTTON_CLASS_NAME =
  "w-fit rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-60";

export function SessionsList() {
  const { data: sessions, isError } = useGetSessionsQuery();
  const [revoke, { isLoading: isRevoking }] = useRevokeSessionMutation();
  const [revokeOthers, { isLoading: isRevokingOthers }] =
    useRevokeOtherSessionsMutation();
  const [isConfirming, setIsConfirming] = useState(false);
  const { showToast } = useToast();
  const isBusy = isRevoking || isRevokingOthers;

  async function run(action: () => Promise<unknown>, message: string) {
    try {
      await action();
      showToast(message);
    } catch (error) {
      showToast(getErrorMessage(error, "Unable to close the session."), "error");
    } finally {
      setIsConfirming(false);
    }
  }

  if (isError) {
    return (
      <p className="text-sm text-red-700">Unable to load the sessions.</p>
    );
  }

  if (!sessions) {
    return <p className="text-sm text-slate-600">Loading sessions...</p>;
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-[var(--color-border)]">
        {sessions.map(({ id, isCurrent, lastUsedAt, userAgent }) => (
          <li
            className="flex flex-col gap-3 py-4 first:pt-0 sm:flex-row sm:items-center sm:justify-between"
            key={id}
          >
            <div>
              <p className="text-sm font-semibold text-slate-950">
                {describeBrowser(userAgent)}
              </p>
              <p className="text-sm text-slate-600">
                {isCurrent
                  ? "This browser"
                  : `Last used ${formatDateTime(lastUsedAt)}`}
              </p>
            </div>
            {isCurrent ? null : (
              <button
                className={BUTTON_CLASS_NAME}
                disabled={isBusy}
                onClick={() =>
                  run(() => revoke(id).unwrap(), "Session closed.")
                }
                type="button"
              >
                Close
              </button>
            )}
          </li>
        ))}
      </ul>

      {sessions.length < 2 ? null : isConfirming ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-700">
            Sign out everywhere except on this browser?
          </p>
          <button
            className={BUTTON_CLASS_NAME}
            disabled={isBusy}
            onClick={() =>
              run(() => revokeOthers().unwrap(), "Other sessions closed.")
            }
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
        </div>
      ) : (
        <button
          className={BUTTON_CLASS_NAME}
          onClick={() => setIsConfirming(true)}
          type="button"
        >
          Close all other sessions
        </button>
      )}
    </div>
  );
}
