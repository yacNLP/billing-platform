import type { ReactNode } from "react";

import { LocaleSwitch } from "@/i18n/locale-switch";

/** The pages that need no account: a single card in the middle. */
export function PublicCard({
  children,
  eyebrow = "RevenueOps",
  title,
}: {
  children?: ReactNode;
  eyebrow?: string;
  title: string;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-16 sm:px-6">
      <LocaleSwitch />
      <div className="w-full max-w-lg rounded-3xl border border-[var(--color-border)] bg-white p-6 shadow-[0_24px_80px_rgba(15,23,42,0.08)] sm:p-8">
        <p className="break-words text-sm font-medium text-[var(--color-accent)]">
          {eyebrow}
        </p>
        <h1 className="mt-2 break-words text-2xl font-semibold tracking-tight text-slate-950">
          {title}
        </h1>
        <div className="mt-6 space-y-5">{children}</div>
      </div>
    </main>
  );
}
