"use client";

import type { PlatformWorkspace } from "@/features/platform/types";
import {
  planStatusClassNames,
  planStatusLabels,
} from "@/features/workspace-plan/labels";
import { useI18n } from "@/i18n/i18n";

const className =
  "rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap";

export function PlanBadge({
  closedAt,
  plan,
}: Pick<PlatformWorkspace, "closedAt" | "plan">) {
  const { t } = useI18n();

  return (
    <span className="flex flex-wrap items-center gap-2">
      {plan.offer ? (
        <span className="text-sm text-slate-700">{plan.offer.name}</span>
      ) : null}
      <span className={`${className} ${planStatusClassNames[plan.status]}`}>
        {t(planStatusLabels[plan.status])}
      </span>
      {closedAt ? (
        <span
          className={`${className} border-slate-300 bg-slate-700 text-white`}
        >
          {t("Closed")}
        </span>
      ) : plan.isReadOnly ? (
        <span className={`${className} border-red-200 bg-red-50 text-red-700`}>
          {t("Read-only")}
        </span>
      ) : null}
    </span>
  );
}
