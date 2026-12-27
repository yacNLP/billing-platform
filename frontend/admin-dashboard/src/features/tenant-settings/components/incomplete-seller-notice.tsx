"use client";

import Link from "next/link";

import { useCan } from "@/features/auth/use-can";
import { useGetTenantSettingsQuery } from "@/features/tenant-settings/tenant-settings-api";
import { useI18n } from "@/i18n/i18n";

/**
 * An invoice never changes once issued: whoever creates one has to know that it
 * will have neither the legal identity of the company nor its VAT.
 */
export function IncompleteSellerNotice() {
  const { t } = useI18n();
  const can = useCan();
  const { data: settings } = useGetTenantSettingsQuery();

  if (!settings || settings.vatRegime) {
    return null;
  }

  return (
    <p
      className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900"
      role="status"
    >
      {t(
        "Your company is not completely described: this invoice will have neither its SIREN nor its VAT, and an issued invoice cannot be changed.",
      )}{" "}
      {can("settings.manage") ? (
        <Link className="font-semibold underline" href="/settings">
          {t("Complete the settings first")}
        </Link>
      ) : null}
    </p>
  );
}
