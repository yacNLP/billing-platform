"use client";

import type { PropsWithChildren } from "react";

import { ToastProvider } from "@/components/admin/toast-provider";
import { AuthBootstrap } from "@/features/auth/components/auth-bootstrap";
import { I18nProvider } from "@/i18n/i18n";
import type { Locale } from "@/i18n/locale";
import { StoreProvider } from "@/store/provider";

export function AppProvider({
  children,
  locale,
}: PropsWithChildren<{ locale: Locale }>) {
  return (
    <I18nProvider initialLocale={locale}>
      <StoreProvider>
        <ToastProvider>
          <AuthBootstrap />
          {children}
        </ToastProvider>
      </StoreProvider>
    </I18nProvider>
  );
}
