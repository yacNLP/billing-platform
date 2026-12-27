"use client";

import Link from "next/link";
import type { PropsWithChildren } from "react";

import { selectIsAuthenticated } from "@/features/auth/selectors";
import { LEGAL_DOCUMENTS } from "@/features/legal/documents";
import { useI18n } from "@/i18n/i18n";
import { LocaleSwitch } from "@/i18n/locale-switch";
import { env } from "@/lib/env";
import { useAppSelector } from "@/store/hooks";

const linkClassName =
  "text-sm font-medium text-slate-700 hover:text-slate-950 hover:underline underline-offset-4";

/** The pages that anybody can read. */
export function PublicShell({ children }: PropsWithChildren) {
  const { t } = useI18n();
  const isAuthenticated = useAppSelector(selectIsAuthenticated);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-[var(--color-border)] bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4">
          <Link
            className="flex items-center gap-3 font-semibold text-slate-950"
            href="/"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-accent)] text-sm text-white"
            >
              RO
            </span>
            RevenueOps
          </Link>
          <nav
            aria-label={t("Site")}
            className="flex flex-wrap items-center gap-x-5 gap-y-3"
          >
            <Link className={linkClassName} href="/pricing">
              {t("Prices")}
            </Link>
            <LocaleSwitch className="" />
            {isAuthenticated ? (
              <Link
                className="rounded-xl bg-slate-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
                href="/dashboard"
              >
                {t("Open the dashboard")}
              </Link>
            ) : (
              <Link className={linkClassName} href="/login">
                {t("Sign in")}
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-[var(--color-border)] bg-white">
        <nav
          aria-label={t("Legal")}
          className="mx-auto flex w-full max-w-6xl flex-wrap gap-x-6 gap-y-3 px-5 py-6"
        >
          {LEGAL_DOCUMENTS.map(({ label, slug }) => (
            <Link className={linkClassName} href={`/legal/${slug}`} key={slug}>
              {t(label)}
            </Link>
          ))}
          {env.contactEmail ? (
            <a className={linkClassName} href={`mailto:${env.contactEmail}`}>
              {t("Contact")}
            </a>
          ) : null}
        </nav>
      </footer>
    </div>
  );
}
