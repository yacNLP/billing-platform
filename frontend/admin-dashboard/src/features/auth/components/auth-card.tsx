import type { PropsWithChildren } from "react";

type AuthCardProps = PropsWithChildren<{
  description: string;
  title: string;
}>;

/** A page opened from an email, outside the dashboard. */
export function AuthCard({ children, description, title }: AuthCardProps) {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-16">
      <div className="w-full max-w-md rounded-3xl border border-[var(--color-border)] bg-white p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)]">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            RevenueOps Platform
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-slate-950">
            {title}
          </h1>
          <p className="text-sm leading-6 text-slate-600">{description}</p>
        </div>
        <div className="mt-8 space-y-5">{children}</div>
      </div>
    </main>
  );
}
