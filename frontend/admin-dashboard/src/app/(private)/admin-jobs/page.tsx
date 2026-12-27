"use client";

import { useI18n } from "@/i18n/i18n";
import { AccessRequired } from "@/components/admin/access-required";
import { useCan } from "@/features/auth/use-can";
import { AdminJobsPanel } from "@/features/admin-jobs/components/admin-jobs-panel";

export default function AdminJobsPage() {
  const { t } = useI18n();
  const can = useCan();

  if (!can("jobs.run")) {
    return <AccessRequired eyebrow={t("Automation")} />;
  }

  return <AdminJobsPanel />;
}
