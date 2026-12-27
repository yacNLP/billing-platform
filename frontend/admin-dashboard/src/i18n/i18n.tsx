"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";

import { createI18n, type I18n } from "@/i18n/create-i18n";
import { LOCALE_COOKIE, type Locale } from "@/i18n/locale";

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

type I18nContextValue = I18n & { setLocale: (locale: Locale) => void };

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  children,
  initialLocale,
}: PropsWithChildren<{ initialLocale: Locale }>) {
  const [locale, setCurrentLocale] = useState(initialLocale);
  const setLocale = useCallback((next: Locale) => {
    // For the server, which renders the next page.
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
    setCurrentLocale(next);
  }, []);
  // Also for a page in the language of its reader, whatever the cookie says.
  useEffect(() => {
    const previous = document.documentElement.lang;
    document.documentElement.lang = locale;

    return () => {
      document.documentElement.lang = previous;
    };
  }, [locale]);
  const value = useMemo(
    () => ({ ...createI18n(locale), setLocale }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const value = useContext(I18nContext);

  if (!value) {
    throw new Error("useI18n must be used inside I18nProvider");
  }

  return value;
}
