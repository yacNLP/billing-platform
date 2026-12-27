import type { PlanStatus } from "@/features/workspace-plan/types";
import type { MessageKey } from "@/i18n/create-i18n";

export const planStatusLabels: Record<PlanStatus, MessageKey> = {
  PILOT: "Pilot",
  TRIALING: "Trial",
  ACTIVE: "Paid",
  PAST_DUE: "Unpaid",
  ENDED: "Ended",
};

export const planStatusClassNames: Record<PlanStatus, string> = {
  PILOT: "border-violet-200 bg-violet-50 text-violet-800",
  TRIALING: "border-blue-200 bg-blue-50 text-blue-800",
  ACTIVE: "border-emerald-200 bg-emerald-50 text-emerald-700",
  PAST_DUE: "border-amber-200 bg-amber-50 text-amber-900",
  ENDED: "border-slate-200 bg-slate-100 text-slate-700",
};
