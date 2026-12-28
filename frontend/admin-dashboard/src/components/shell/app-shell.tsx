"use client";

import type { PropsWithChildren } from "react";

import { useI18n } from "@/i18n/i18n";
import { Sidebar } from "@/components/navigation/sidebar";
import { Topbar } from "@/components/navigation/topbar";
import { AccountLocale } from "@/features/account/components/account-locale";
import { TwoFactorGate } from "@/features/account/components/two-factor-gate";
import { SupportBanner } from "@/features/platform/components/support-banner";
import { TermsBanner } from "@/features/workspace/components/terms-banner";
import { PlanBanner } from "@/features/workspace-plan/components/plan-banner";
import { EmailVerificationBanner } from "@/features/account/components/email-verification-banner";

export function AppShell({ children }: PropsWithChildren) {
  const { t } = useI18n();
  return (
    <div className="min-h-screen px-3 py-3 sm:px-6 sm:py-6">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-white focus:px-4 focus:py-3 focus:text-sm focus:font-medium focus:shadow-lg"
        href="#content"
      >
        {t("Skip to the content")}
      </a>
      <div className="mx-auto flex w-full max-w-[1700px] flex-col gap-6 lg:flex-row lg:items-start">
        <Sidebar />

        {/* Main content stays flexible so future shell steps can grow here. */}
        <div className="min-w-0 flex-1 space-y-4" id="content" tabIndex={-1}>
          <AccountLocale />
          <Topbar />
          <SupportBanner />
          <PlanBanner />
          <TermsBanner />
          <EmailVerificationBanner />
          <TwoFactorGate>{children}</TwoFactorGate>
        </div>
      </div>
    </div>
  );
}
