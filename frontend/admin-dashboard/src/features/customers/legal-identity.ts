import type { MessageKey } from "@/i18n/create-i18n";
import type { Customer, VatTreatment } from "@/features/customers/types";

export const vatTreatmentLabels: Record<VatTreatment, MessageKey> = {
  DOMESTIC: "With VAT",
  REVERSE_CHARGE: "Company in another EU country (reverse charge)",
  OUTSIDE_EU: "Company outside the EU (no VAT)",
};

/** What an invoice between French companies mentions about its buyer. */
export function getMissingMentions(customer: Customer): MessageKey[] {
  const mentions: [MessageKey, string | null][] = [
    ["address", customer.addressLine1],
    ["postal code", customer.postalCode],
    ["city", customer.city],
    ["country", customer.country],
  ];

  if (!customer.country || customer.country === "FR") {
    mentions.push(["SIREN", customer.siren]);
  }

  return mentions.filter(([, value]) => !value).map(([label]) => label);
}
