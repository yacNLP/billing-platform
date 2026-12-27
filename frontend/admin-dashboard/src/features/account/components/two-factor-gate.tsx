"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { PropsWithChildren } from "react";

import { StatePanel } from "@/components/admin/state-panel";
import { useGetAccountQuery } from "@/features/account/account-api";
import { useI18n } from "@/i18n/i18n";

/**
 * In place of the pages that the API refuses until two-factor authentication is
 * on: every page of a workspace that asks for it, or the administration of
 * RevenueOps.
 */
export function TwoFactorGate({ children }: PropsWithChildren) {
  const { t } = useI18n();
  const pathname = usePathname();
  const { data: account } = useGetAccountQuery();
  const isStaffPage = pathname.startsWith("/platform");
  const isClosed =
    account?.twoFactor.isRequired ||
    (isStaffPage &&
      account?.isStaff &&
      account.twoFactor.isAvailable &&
      !account.twoFactor.isEnabled);

  if (!isClosed || pathname === "/account") {
    return children;
  }

  return (
    <StatePanel
      action={
        <Link
          className="inline-block rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
          href="/account"
        >
          {t("Open my account")}
        </Link>
      }
      eyebrow={t("Security")}
      message={
        isStaffPage
          ? t(
              "The internal administration opens every company: it asks for a second factor at sign in.",
            )
          : t(
              "This company asks each member for a second factor at sign in. Turn it on in your account to go on.",
            )
      }
      title={t("Turn on two-factor authentication")}
    />
  );
}
