"use client";

import { AccessRequired } from "@/components/admin/access-required";
import { RevenueActionsList } from "@/features/revenue-actions/components/revenue-actions-list";
import { useCan } from "@/features/auth/use-can";
import { useI18n } from "@/i18n/i18n";

export default function Page() {
  const { t } = useI18n();
  const can = useCan();

  return can("reports.read") ? (
    <RevenueActionsList />
  ) : (
    <AccessRequired eyebrow={t("Action Center")} />
  );
}
