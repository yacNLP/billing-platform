"use client";

import Link from "next/link";

import { PageHeader } from "@/components/admin/page-header";
import { useGetAccountQuery } from "@/features/account/account-api";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";

const PAGES: { href: string; title: MessageKey; description: MessageKey }[] = [
  {
    href: "/customers",
    title: "Customers",
    description: "Their details, their subscriptions and their access.",
  },
  {
    href: "/subscriptions",
    title: "Subscriptions",
    description: "What each customer pays for, and until when.",
  },
  {
    href: "/invoices",
    title: "Invoices",
    description: "Find an invoice, and send it again.",
  },
];

/** The first page of who does not see the figures of the company. */
export function WelcomePanel() {
  const { t } = useI18n();
  const { data: account } = useGetAccountQuery();

  return (
    <main className="space-y-6">
      <PageHeader
        description={t("What you can open with your role.")}
        eyebrow={account?.workspace.name ?? t("Workspace")}
        title={t("Overview")}
      />
      <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {PAGES.map(({ description, href, title }) => (
          <li key={href}>
            <Link
              className="block h-full rounded-[1.5rem] border border-[var(--color-border)] bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)] transition hover:border-slate-300"
              href={href}
            >
              <span className="block text-lg font-semibold text-slate-950">
                {t(title)}
              </span>
              <span className="mt-1 block text-sm leading-6 text-slate-600">
                {t(description)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
