"use client";

import Link from "next/link";

import { useGetAccountQuery } from "@/features/account/account-api";
import { selectIsAdmin } from "@/features/auth/selectors";
import type { WorkspacePlan } from "@/features/workspace-plan/types";
import { useGetWorkspacePlanQuery } from "@/features/workspace-plan/workspace-plan-api";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { useAppSelector } from "@/store/hooks";

const DAY_MS = 24 * 60 * 60 * 1000;
const SHOWN_BEFORE_MS = 7 * DAY_MS;

function describe(
  plan: WorkspacePlan,
): { date: string; isDanger?: boolean; message: MessageKey } | null {
  const { endsAt, isReadOnly, readOnlyFrom, reason } = plan;

  if (isReadOnly) {
    return {
      date: "",
      isDanger: true,
      message:
        reason === "TRIAL_ENDED"
          ? "The free trial has ended: this workspace is read-only. Nothing is deleted, and it opens again as soon as you subscribe."
          : reason === "UNPAID"
            ? "RevenueOps is unpaid: this workspace is read-only. Nothing is deleted, and it opens again once the payment succeeds."
            : "The subscription to RevenueOps has ended: this workspace is read-only. Nothing is deleted, and it opens again as soon as you subscribe.",
    };
  }

  if (reason === "UNPAID" && readOnlyFrom) {
    return {
      date: readOnlyFrom,
      message:
        "The last payment of RevenueOps failed. Without a payment, this workspace becomes read-only on {date}.",
    };
  }

  if (endsAt) {
    return {
      date: endsAt,
      message:
        "The subscription to RevenueOps stops on {date}. This workspace then becomes read-only.",
    };
  }

  return reason === "TRIAL_ENDED" &&
    readOnlyFrom &&
    new Date(readOnlyFrom).getTime() - Date.now() < SHOWN_BEFORE_MS
    ? {
        date: readOnlyFrom,
        message:
          "The free trial ends on {date}. Without a subscription, this workspace then becomes read-only.",
      }
    : null;
}

/** What will stop, or has stopped, for want of a subscription to RevenueOps. */
export function PlanBanner() {
  const { formatDate, t } = useI18n();
  const isAdmin = useAppSelector(selectIsAdmin);
  const { data: account } = useGetAccountQuery();
  const { data: plan } = useGetWorkspacePlanQuery();
  const notice = plan ? describe(plan) : null;

  if (!notice || account?.supportUntil) {
    return null;
  }

  return (
    <div
      className={`flex flex-col gap-3 rounded-[1.5rem] border px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${
        notice.isDanger
          ? "border-red-200 bg-red-50 text-red-900"
          : "border-amber-200 bg-amber-50 text-amber-950"
      }`}
      role="status"
    >
      <p className="min-w-0 text-sm leading-6">
        {t(notice.message, {
          date: notice.date ? formatDate(notice.date) : "",
        })}
      </p>
      {isAdmin ? (
        <Link
          className="shrink-0 rounded-xl border border-current bg-white px-4 py-2 text-center text-sm font-medium transition hover:bg-slate-50"
          href="/settings/plan"
        >
          {t("See the subscription")}
        </Link>
      ) : null}
    </div>
  );
}
