"use client";

import { AnalyticsSummaryPanel } from "@/features/analytics/components/analytics-summary-panel";
import { useCan } from "@/features/auth/use-can";
import { WelcomePanel } from "@/features/onboarding/components/welcome-panel";

export default function DashboardPage() {
  const can = useCan();

  // The figures are not for every role.
  return can("reports.read") ? <AnalyticsSummaryPanel /> : <WelcomePanel />;
}
