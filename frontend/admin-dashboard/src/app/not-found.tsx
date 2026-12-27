"use client";

import Link from "next/link";

import { useI18n } from "@/i18n/i18n";

export default function NotFound() {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-start justify-center gap-4 px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-slate-950">
        {t("This page does not exist")}
      </h1>
      <p className="text-base leading-7 text-slate-600">
        {t("The link may be old, or incomplete.")}
      </p>
      <Link
        className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
        href="/dashboard"
      >
        {t("Go to the dashboard")}
      </Link>
    </main>
  );
}
