"use client";

import { StatePanel } from "@/components/admin/state-panel";
import { useI18n } from "@/i18n/i18n";

/** In place of a page that the role of the user does not open. */
export function AccessRequired({ eyebrow }: { eyebrow: string }) {
  const { t } = useI18n();

  return (
    <StatePanel
      eyebrow={eyebrow}
      message={t(
        "Your role does not open this page. An administrator of your workspace can change it.",
      )}
      title={t("Access required")}
    />
  );
}
