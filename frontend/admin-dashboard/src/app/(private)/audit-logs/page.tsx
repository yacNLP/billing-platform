"use client";

import { useI18n } from "@/i18n/i18n";
import { StatePanel } from "@/components/admin/state-panel";
import { selectIsAdmin } from "@/features/auth/selectors";
import { AuditLogsList } from "@/features/audit-logs/components/audit-logs-list";
import { useAppSelector } from "@/store/hooks";

export default function AuditLogsPage() {
  const { t } = useI18n();
  const isAdmin = useAppSelector(selectIsAdmin);

  if (!isAdmin) {
    return (
      <StatePanel
        eyebrow={t("Audit Logs")}
        title={t("Admin access required")}
        message={t(
          "Audit logs contain security-sensitive workspace activity and are only available to admins.",
        )}
      />
    );
  }

  return <AuditLogsList />;
}
