"use client";

import type { PropsWithChildren } from "react";

import { StatePanel } from "@/components/admin/state-panel";
import { useGetAccountQuery } from "@/features/account/account-api";
import { useI18n } from "@/i18n/i18n";

/** The API refuses the others anyway. */
export default function PlatformLayout({ children }: PropsWithChildren) {
  const { t } = useI18n();
  const { data: account } = useGetAccountQuery();

  if (!account) {
    return null;
  }

  return account.isStaff && !account.supportUntil ? (
    children
  ) : (
    <StatePanel
      eyebrow={t("RevenueOps")}
      message={t("This page is for the staff of RevenueOps.")}
      title={t("Page not found")}
    />
  );
}
