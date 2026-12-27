"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { useToast } from "@/components/admin/toast-provider";
import { PublicCard } from "@/components/public/public-card";
import { useHashToken } from "@/components/public/use-hash-token";
import { TestModeNotice } from "@/features/online-payments/components/pay-form";
import {
  OpenLink,
  RequestLink,
} from "@/features/portal/components/portal-sign-in";
import { PortalContext } from "@/features/portal/components/portal-ui";
import {
  useCloseSessionMutation,
  useGetOverviewQuery,
} from "@/features/portal/portal-api";
import type { PortalOverview } from "@/features/portal/types";
import type { MessageKey } from "@/i18n/create-i18n";
import { I18nProvider, useI18n } from "@/i18n/i18n";

const PAGES: { label: MessageKey; path: string }[] = [
  { label: "Overview", path: "" },
  { label: "Invoices", path: "/invoices" },
  { label: "Payments", path: "/payments" },
  { label: "Subscriptions", path: "/subscriptions" },
  { label: "My details", path: "/account" },
];

/** Shows the pages of a customer, or asks who they are. */
export function PortalShell({
  children,
  companyKey,
}: {
  children: ReactNode;
  companyKey: string;
}) {
  const { t } = useI18n();
  const token = useHashToken();
  const { data, error, isLoading } = useGetOverviewQuery(undefined, {
    skip: token !== "",
  });

  if (token) {
    return <OpenLink companyKey={companyKey} token={token} />;
  }

  if (token === null || isLoading) {
    return <PublicCard title={t("Loading...")} />;
  }

  const isSignedOut = error && "status" in error && error.status === 401;

  // Signed in to the portal of another company: this one asks again.
  if (isSignedOut || (data && data.company.key !== companyKey)) {
    return <RequestLink companyKey={companyKey} />;
  }

  if (!data) {
    return (
      <PublicCard title={t("Unable to load this page.")}>
        <p className="text-sm leading-6 text-slate-600">
          {t("Try again in a moment.")}
        </p>
      </PublicCard>
    );
  }

  const { locale } = data.customer;

  return (
    <I18nProvider initialLocale={locale} key={locale}>
      <PortalContext value={data}>
        <SignedIn overview={data}>{children}</SignedIn>
      </PortalContext>
    </I18nProvider>
  );
}

function SignedIn({
  children,
  overview: { company, customer, payment },
}: {
  children: ReactNode;
  overview: PortalOverview;
}) {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const pathname = usePathname();
  const root = `/portal/${company.key}`;
  const [closeSession, { isLoading }] = useCloseSessionMutation();

  async function signOut() {
    try {
      await closeSession({ isEverywhere: false }).unwrap();
    } catch (error) {
      showToast(getErrorMessage(error, t("Try again in a moment.")), "error");
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <header className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="break-words text-sm font-medium text-[var(--color-accent)]">
              {company.name}
            </p>
            <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
              {customer.name}
            </h1>
          </div>
          <button
            className="rounded-xl border border-[var(--color-border)] bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            disabled={isLoading}
            onClick={signOut}
            type="button"
          >
            {t("Sign out")}
          </button>
        </div>
        <nav
          aria-label={t("My customer area")}
          className="flex flex-wrap gap-2"
        >
          {PAGES.map(({ label, path }) => {
            const href = root + path;
            const isCurrent =
              path === "" ? pathname === root : pathname.startsWith(href);

            return (
              <Link
                aria-current={isCurrent ? "page" : undefined}
                className={`rounded-xl border px-3 py-2 text-sm font-medium transition sm:px-4 ${
                  isCurrent
                    ? "border-slate-950 bg-slate-950 text-white"
                    : "border-[var(--color-border)] bg-white text-slate-700 hover:bg-slate-50"
                }`}
                href={href}
                key={path}
              >
                {t(label)}
              </Link>
            );
          })}
        </nav>
        {payment.isTestMode ? <TestModeNotice /> : null}
      </header>
      <main className="mt-6 space-y-6">{children}</main>
      <footer className="mt-10 text-sm leading-6 text-slate-600">
        {t("A question? Write to")}{" "}
        <a
          className="font-medium text-[var(--color-accent)] underline underline-offset-4"
          href={`mailto:${company.email}`}
        >
          {company.email}
        </a>
        {company.phone ? ` · ${company.phone}` : null}
      </footer>
    </div>
  );
}
