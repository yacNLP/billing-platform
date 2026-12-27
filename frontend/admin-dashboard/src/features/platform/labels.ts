import type { MessageKey } from "@/i18n/create-i18n";

const actionLabels: Record<string, MessageKey> = {
  "offer.created": "Offer created",
  "offer.updated": "Offer changed",
  "support.entered": "Support visit started",
  "support.left": "Support visit ended",
  "workspace.plan_set": "Offer or trial granted",
  "workspace.plan_synced": "Subscription read at Stripe again",
  "workspace.reopened": "Workspace opened again",
};

export const getActionLabel = (action: string): MessageKey =>
  actionLabels[action] ?? "Other action";
