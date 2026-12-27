import type { RegularizationResolution } from "@/features/invoices/types";
import type { MessageKey } from "@/i18n/create-i18n";

export const resolutionLabels: Record<RegularizationResolution, MessageKey> = {
  KEPT_DUE: "Keep it: the period stays due in full",
  VOIDED: "Void it: nothing is due for this period",
  HANDLED_EXTERNALLY: "Refunded or credited outside RevenueOps",
};
