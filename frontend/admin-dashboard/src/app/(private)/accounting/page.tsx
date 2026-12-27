"use client";

import { useI18n } from "@/i18n/i18n";
import { AccessRequired } from "@/components/admin/access-required";
import { AccountingPage } from "@/features/accounting/components/accounting-page";
import { useCan } from "@/features/auth/use-can";

export default function Page() {
  const { t } = useI18n();
  const can = useCan();

  return can("accounting.manage") ? (
    <AccountingPage />
  ) : (
    <AccessRequired eyebrow={t("Accounting")} />
  );
}
