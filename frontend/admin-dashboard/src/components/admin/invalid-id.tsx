"use client";

import { StatePanel } from "@/components/admin/state-panel";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";

type InvalidIdProps = Record<"eyebrow" | "message" | "title", MessageKey>;

/** For the pages rendered by the server, which has no translator. */
export function InvalidId({ eyebrow, message, title }: InvalidIdProps) {
  const { t } = useI18n();

  return (
    <StatePanel eyebrow={t(eyebrow)} message={t(message)} title={t(title)} />
  );
}
