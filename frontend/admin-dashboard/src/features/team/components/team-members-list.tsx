"use client";

import { ReactNode, useState } from "react";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { PageHeader } from "@/components/admin/page-header";
import { StatePanel } from "@/components/admin/state-panel";
import { useToast } from "@/components/admin/toast-provider";
import { useGetAccountQuery } from "@/features/account/account-api";
import { selectAuthSession } from "@/features/auth/selectors";
import {
  type AuthRole,
  grantablePermissions,
  roleLabels,
} from "@/features/auth/permissions";
import {
  useDeleteTeamMemberMutation,
  useGetTeamMembersQuery,
} from "@/features/team/team-api";
import type { TeamMember } from "@/features/team/types";
import { useAppSelector } from "@/store/hooks";

type TeamMembersListProps = {
  action?: ReactNode;
  onEditAccess: (member: TeamMember) => void;
  onTransfer: (member: TeamMember) => void;
};

function getRoleBadgeClass(role: AuthRole) {
  return role === "ADMIN"
    ? "border-indigo-200 bg-indigo-50 text-indigo-700"
    : "border-slate-200 bg-slate-50 text-slate-700";
}

function getTeamActionErrorMessage(error: unknown): MessageKey | null {
  if (typeof error === "object" && error !== null && "status" in error) {
    const status = (error as { status?: number | string }).status;
    const data = (error as { data?: { message?: unknown } }).data;
    const rawMessage = Array.isArray(data?.message)
      ? data.message.join(" ")
      : typeof data?.message === "string"
        ? data.message
        : "";
    const message = rawMessage.toLowerCase();

    if (status === 403 && message.includes("admin")) {
      return "At least one admin must remain in the workspace.";
    }

    if (status === 400 && message.includes("yourself")) {
      return "You cannot delete your own account.";
    }

    if (status === 404) {
      return "This team member no longer exists or belongs to another workspace.";
    }
  }

  return null;
}

type TeamMemberRowProps = {
  canTransfer: boolean;
  currentUserId?: number;
  member: TeamMember;
  onEditAccess: (member: TeamMember) => void;
  onTransfer: (member: TeamMember) => void;
};

function TeamMemberRow({
  canTransfer,
  currentUserId,
  member,
  onEditAccess,
  onTransfer,
}: TeamMemberRowProps) {
  const { formatDate, getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  const [deleteMember, { isLoading: isDeleting }] =
    useDeleteTeamMemberMutation();

  const isCurrentUser = currentUserId === member.id;
  const extras = grantablePermissions.filter(({ permission }) =>
    member.extraPermissions.includes(permission),
  );

  function explain(error: unknown, fallback: string) {
    const known = getTeamActionErrorMessage(error);

    return known ? t(known) : getErrorMessage(error, fallback);
  }

  async function handleDelete() {
    setRowError(null);

    try {
      await deleteMember(member.id).unwrap();
      setIsConfirmingDelete(false);
      showToast(t("Team member deleted."));
    } catch (error) {
      setRowError(explain(error, t("Unable to delete team member.")));
    }
  }

  return (
    <article className="rounded-[1.5rem] border border-[var(--color-border)] bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)]">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="truncate text-base font-semibold text-slate-950">
              {member.name ?? member.email}
            </h3>
            <span
              className={[
                "rounded-full border px-3 py-1 text-xs font-semibold",
                getRoleBadgeClass(member.role),
              ].join(" ")}
            >
              {t(roleLabels[member.role].name)}
            </span>
            {member.isOwner ? (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                {t("Owner")}
              </span>
            ) : null}
            {member.hasTwoFactor ? (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                {t("Two-factor on")}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {member.name ? `${member.email} · ` : ""}
            {t("Added {createdAt}", {
              createdAt: formatDate(member.createdAt),
            })}
          </p>
          {extras.length > 0 ? (
            <p className="mt-1 text-sm text-slate-600">
              {t("Also allowed: {permissions}", {
                permissions: extras.map(({ label }) => t(label)).join(" · "),
              })}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          {isCurrentUser || member.isOwner ? null : (
            <button
              className="w-fit rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              onClick={() => onEditAccess(member)}
              type="button"
            >
              {t("Change the access")}
            </button>
          )}
          {canTransfer && member.role === "ADMIN" && !member.isOwner ? (
            <button
              className="w-fit rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              onClick={() => onTransfer(member)}
              type="button"
            >
              {t("Make owner")}
            </button>
          ) : null}
          {isCurrentUser ? (
            <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-600">
              {t("Current user")}
            </p>
          ) : member.isOwner ? null : !isConfirmingDelete ? (
            <button
              className="w-fit rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isDeleting}
              onClick={() => setIsConfirmingDelete(true)}
              type="button"
            >
              {t("Delete")}
            </button>
          ) : (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-3">
              <p className="text-sm font-medium text-red-900">
                {t("Delete member?")}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  className="rounded-xl bg-red-700 px-3 py-2 text-sm font-medium text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isDeleting}
                  onClick={handleDelete}
                  type="button"
                >
                  {isDeleting ? t("Deleting...") : t("Confirm")}
                </button>
                <button
                  className="rounded-xl border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50"
                  onClick={() => setIsConfirmingDelete(false)}
                  type="button"
                >
                  {t("Cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {rowError ? (
        <p className="mt-4 text-sm text-red-600" role="alert">
          {rowError}
        </p>
      ) : null}
    </article>
  );
}

export function TeamMembersList({
  action,
  onEditAccess,
  onTransfer,
}: TeamMembersListProps) {
  const { t } = useI18n();
  const session = useAppSelector(selectAuthSession);
  const { data: account } = useGetAccountQuery();
  const { data, isError, isLoading } = useGetTeamMembersQuery();

  if (isLoading) {
    return (
      <StatePanel
        eyebrow={t("Workspace")}
        message={t("Loading team members...")}
        title={t("Team")}
      />
    );
  }

  if (isError) {
    return (
      <StatePanel
        eyebrow={t("Workspace")}
        message={t("Unable to load team members.")}
        title={t("Team unavailable")}
      />
    );
  }

  const members = data ?? [];

  return (
    <main className="space-y-6">
      <PageHeader
        action={action}
        eyebrow={t("Workspace")}
        title={t("Team")}
        description={t("Manage who can access this RevenueOps workspace.")}
      />

      {members.length === 0 ? (
        <StatePanel
          action={action}
          eyebrow={t("Workspace")}
          message={t("Invite the first team member to share workspace access.")}
          title={t("No team members yet")}
        />
      ) : (
        <div className="space-y-3">
          {members.map((member) => (
            <TeamMemberRow
              canTransfer={account?.isOwner ?? false}
              key={member.id}
              onEditAccess={onEditAccess}
              onTransfer={onTransfer}
              currentUserId={session?.userId}
              member={member}
            />
          ))}
        </div>
      )}
    </main>
  );
}
