import type { ReactNode } from "react";

/** A part of a page, with what it means under its title. */
export function SectionCard({
  action,
  children,
  description,
  isStale = false,
  title,
}: {
  action?: ReactNode;
  children: ReactNode;
  description: string;
  /** Still the previous figures, while the next ones load. */
  isStale?: boolean;
  title: string;
}) {
  return (
    <section
      aria-busy={isStale}
      className="min-w-0 space-y-6 rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)] sm:p-7"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-xl font-semibold tracking-tight text-slate-950">
            {title}
          </h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
            {description}
          </p>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div
        className={`space-y-6 transition-opacity ${isStale ? "opacity-60" : ""}`}
      >
        {children}
      </div>
    </section>
  );
}
