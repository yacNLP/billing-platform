"use client";

import { useI18n } from "@/i18n/i18n";
import { StatePanel } from "@/components/admin/state-panel";
import { selectIsAdmin } from "@/features/auth/selectors";
import { AdminJobsPanel } from "@/features/admin-jobs/components/admin-jobs-panel";
import { useAppSelector } from "@/store/hooks";

export default function AdminJobsPage() {
  const { t } = useI18n();
  const isAdmin = useAppSelector(selectIsAdmin);

  if (!isAdmin) {
    return (
      <StatePanel
        eyebrow={t("Automation")}
        title={t("Admin access required")}
        message={t(
          "Admin jobs can change billing data and are available to workspace admins only.",
        )}
      />
    );
  }

  return <AdminJobsPanel />;
}
