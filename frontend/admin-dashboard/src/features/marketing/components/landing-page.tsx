"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { selectIsAuthenticated } from "@/features/auth/selectors";
import { PublicShell } from "@/features/marketing/components/public-shell";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { useAppSelector } from "@/store/hooks";

const features: { text: MessageKey; title: MessageKey }[] = [
  {
    title: "Each period billed once",
    text: "Subscriptions renew by themselves, and the same period is never billed twice. A trial, a suspension or a cancellation is previewed before you confirm it.",
  },
  {
    title: "Invoices that cannot be altered",
    text: "Continuous numbering, VAT for each line, a PDF frozen when the invoice is issued. A mistake is corrected with a credit note.",
  },
  {
    title: "Paid online",
    text: "Your customer opens a link and pays by card or direct debit. The money goes to your own Stripe account, and the invoice is settled by itself.",
  },
  {
    title: "Late payments followed up",
    text: "Reminders leave on the days you choose. The action center lists what needs you: an unpaid invoice, a failed payment, a suspension that lasts.",
  },
  {
    title: "Your revenue, day by day",
    text: "Recurring revenue, what is overdue, how many payments succeed: the figures come from your invoices, not from a spreadsheet.",
  },
  {
    title: "Your data stays yours",
    text: "Import your customers from a file, export everything at any time, and see in the audit logs who did what.",
  },
];

/** For the visitors: who has a session goes to the dashboard. */
export function LandingPage() {
  const { locale, t } = useI18n();
  const router = useRouter();
  const isAuthenticated = useAppSelector(selectIsAuthenticated);

  useEffect(() => {
    if (isAuthenticated) {
      router.replace("/dashboard");
    }
  }, [isAuthenticated, router]);

  return (
    <PublicShell>
      <section className="mx-auto w-full max-w-6xl px-5 pb-12 pt-14 sm:pt-20">
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
          {t("Bill your subscriptions without thinking about it")}
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">
          {t(
            "RevenueOps creates the invoices of your B2B subscriptions, sends them, collects them and follows up the late ones.",
          )}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            className="rounded-xl bg-[var(--color-accent)] px-5 py-3 text-sm font-medium text-white transition hover:bg-[var(--color-accent-hover)]"
            href="/signup"
          >
            {t("Create a workspace")}
          </Link>
          <Link
            className="rounded-xl border border-[var(--color-border-strong)] bg-white px-5 py-3 text-sm font-medium text-slate-800 transition hover:bg-slate-50"
            href="/pricing"
          >
            {t("See the prices")}
          </Link>
        </div>
        <Image
          alt={t("The dashboard of RevenueOps, with sample data")}
          className="mt-12 h-auto w-full rounded-2xl border border-[var(--color-border)] shadow-[0_24px_80px_rgba(15,23,42,0.12)]"
          height={1600}
          priority
          sizes="(min-width: 1152px) 1112px, 100vw"
          src={`/landing/dashboard-${locale}.png`}
          width={2560}
        />
      </section>

      <section className="border-y border-[var(--color-border)] bg-white">
        <div className="mx-auto w-full max-w-6xl px-5 py-14">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
            {t("From the contract to the payment")}
          </h2>
          <dl className="mt-8 grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
            {features.map(({ text, title }) => (
              <div key={title}>
                <dt className="font-semibold text-slate-950">{t(title)}</dt>
                <dd className="mt-2 text-sm leading-6 text-slate-600">
                  {t(text)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-5 py-14">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
          {t("Good to know before you start")}
        </h2>
        <ul className="mt-6 max-w-3xl list-disc space-y-3 pl-5 text-sm leading-6 text-slate-700">
          <li>
            {t(
              "Made for companies that sell subscriptions to other companies, in one currency.",
            )}
          </li>
          <li>
            {t(
              "Your electronic invoices need an account at an approved platform. RevenueOps prepares them, and is not such a platform itself.",
            )}
          </li>
          <li>
            {t(
              "RevenueOps does not replace your accountant: have your VAT and your legal mentions checked.",
            )}
          </li>
        </ul>
      </section>
    </PublicShell>
  );
}
