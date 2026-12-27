"use client";

import { useI18n } from "@/i18n/i18n";
import { StatePanel } from "@/components/admin/state-panel";
import { AccountingPage } from "@/features/accounting/components/accounting-page";
import { selectIsAdmin } from "@/features/auth/selectors";
import { useAppSelector } from "@/store/hooks";

export default function Page() {
  const { t } = useI18n();
  const isAdmin = useAppSelector(selectIsAdmin);

  return isAdmin ? (
    <AccountingPage />
  ) : (
    <StatePanel
      eyebrow={t("Accounting")}
      message={t("The accounting entries are only available to admins.")}
      title={t("Admin access required")}
    />
  );
}
