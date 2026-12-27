"use client";

import { missingItemLabels } from "@/features/e-invoicing/labels";
import type { MissingItem } from "@/features/e-invoicing/types";
import { useI18n } from "@/i18n/i18n";

export function MissingItems({ items }: { items: MissingItem[] }) {
  const { t } = useI18n();

  return (
    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">
      {items.map((item) => (
        <li key={item}>{t(missingItemLabels[item])}</li>
      ))}
    </ul>
  );
}
