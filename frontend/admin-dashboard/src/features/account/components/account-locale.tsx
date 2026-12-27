"use client";

import { useEffect } from "react";

import { useGetAccountQuery } from "@/features/account/account-api";
import { useI18n } from "@/i18n/i18n";

/** The dashboard speaks the language of the account, on every device. */
export function AccountLocale() {
  const { data: account } = useGetAccountQuery();
  const { locale, setLocale } = useI18n();
  const accountLocale = account?.locale;

  useEffect(() => {
    if (accountLocale && accountLocale !== locale) {
      setLocale(accountLocale);
    }
  }, [accountLocale, locale, setLocale]);

  return null;
}
