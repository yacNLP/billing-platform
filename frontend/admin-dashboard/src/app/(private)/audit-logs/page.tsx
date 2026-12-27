"use client";

import { useI18n } from "@/i18n/i18n";
import { AccessRequired } from "@/components/admin/access-required";
import { useCan } from "@/features/auth/use-can";
import { AuditLogsList } from "@/features/audit-logs/components/audit-logs-list";

export default function AuditLogsPage() {
  const { t } = useI18n();
  const can = useCan();

  if (!can("audit.read")) {
    return <AccessRequired eyebrow={t("Audit Logs")} />;
  }

  return <AuditLogsList />;
}
