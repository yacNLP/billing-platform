"use client";

import { AccessRequired } from "@/components/admin/access-required";
import { ReportsPage } from "@/features/analytics/components/reports-page";
import { useCan } from "@/features/auth/use-can";
import { useI18n } from "@/i18n/i18n";

export default function Page() {
  const { t } = useI18n();
  const can = useCan();

  return can("reports.read") ? (
    <ReportsPage />
  ) : (
    <AccessRequired eyebrow={t("Analysis")} />
  );
}
