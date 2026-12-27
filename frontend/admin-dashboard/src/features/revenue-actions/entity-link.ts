import type { RevenueAction } from "@/features/revenue-actions/types";
import type { MessageKey } from "@/i18n/create-i18n";

/** Where an action is handled. */
export function getEntityLink(action: RevenueAction): {
  href: string;
  label: MessageKey;
} {
  if (action.entityType === "invoice") {
    return {
      href: "/invoices/" + action.entityId,
      label: "View invoice",
    };
  }

  if (action.entityType === "admin_job") {
    return { href: "/admin-jobs", label: "View jobs" };
  }

  return {
    href: "/subscriptions/" + action.entityId,
    label: "View subscription",
  };
}
