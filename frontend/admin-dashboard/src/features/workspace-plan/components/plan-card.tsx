"use client";

import Link from "next/link";

import { useI18n } from "@/i18n/i18n";

export function PlanCard() {
  const { t } = useI18n();

  return (
    <section
      aria-labelledby="workspace-plan"
      className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8"
    >
      <h3
        className="text-xl font-semibold tracking-tight text-slate-950"
        id="workspace-plan"
      >
        {t("RevenueOps subscription")}
      </h3>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
        {t(
          "What your company pays to use RevenueOps. It has nothing to do with what your customers pay you.",
        )}
      </p>
      <Link
        className="mt-5 inline-block rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
        href="/settings/plan"
      >
        {t("See the subscription")}
      </Link>
    </section>
  );
}
