"use client";

import { useToast } from "@/components/admin/toast-provider";
import { useGetAccountQuery } from "@/features/account/account-api";
import { useOpenSession } from "@/features/auth/use-open-session";
import { useLeaveWorkspaceMutation } from "@/features/platform/platform-api";
import { useI18n } from "@/i18n/i18n";

/** Reminds the staff that they are in the workspace of a company. */
export function SupportBanner() {
  const { formatDateTime, getErrorMessage, t } = useI18n();
  const openSession = useOpenSession();
  const { showToast } = useToast();
  const { data: account } = useGetAccountQuery();
  const [leave, { isLoading }] = useLeaveWorkspaceMutation();

  if (!account?.supportUntil) {
    return null;
  }

  const { supportUntil, workspace } = account;

  async function handleLeave() {
    try {
      const { accessToken } = await leave().unwrap();
      openSession(accessToken, `/platform/workspaces/${workspace.id}`);
    } catch (error) {
      showToast(
        getErrorMessage(error, t("Unable to leave the workspace.")),
        "error",
      );
    }
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-[1.5rem] border border-violet-300 bg-violet-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
      role="status"
    >
      <p className="min-w-0 text-sm leading-6 text-violet-950">
        <strong>
          {t("Support visit: {company}.", { company: workspace.name })}
        </strong>{" "}
        {t("You only read. The company sees this visit, open until {date}.", {
          date: formatDateTime(supportUntil),
        })}
      </p>
      <button
        className="shrink-0 rounded-xl bg-violet-800 px-4 py-2 text-sm font-medium text-white transition hover:bg-violet-900 disabled:opacity-60"
        disabled={isLoading}
        onClick={handleLeave}
        type="button"
      >
        {t("Leave the workspace")}
      </button>
    </div>
  );
}
