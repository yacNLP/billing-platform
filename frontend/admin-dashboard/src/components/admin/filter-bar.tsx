"use client";

import type { FormEvent, ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { useI18n } from "@/i18n/i18n";

type FilterBarProps = {
  /** The rest of the filters, folded until somebody asks for them. */
  children: ReactNode;
  filters: { label: string; value: string | undefined }[];
  isOpen: boolean;
  onToggle: () => void;
  searchLabel: string;
  /** The name of the search in the address of the page. */
  searchParam?: string;
  searchPlaceholder: string;
};

/** The search of a list, always at hand, and the filters in use. */
export function FilterBar({
  children,
  filters,
  isOpen,
  onToggle,
  searchLabel,
  searchParam = "search",
  searchPlaceholder,
}: FilterBarProps) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.get(searchParam) ?? "";
  const active = filters.filter(({ value }) => value);

  function show(params: URLSearchParams) {
    params.set("page", "1");
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(
      new FormData(event.currentTarget).get(searchParam) ?? "",
    ).trim();
    const params = new URLSearchParams(searchParams.toString());

    if (text) {
      params.set(searchParam, text);
    } else {
      params.delete(searchParam);
    }

    show(params);
  }

  return (
    <section className="mt-6 rounded-[1.25rem] border border-[var(--color-border)] bg-white">
      <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
        <form
          className="flex min-w-0 flex-1 gap-2"
          key={search}
          onSubmit={handleSubmit}
          role="search"
        >
          <input
            aria-label={searchLabel}
            className="w-full min-w-0 rounded-xl border border-[var(--color-border)] bg-white px-3.5 py-2.5 text-sm text-slate-950 outline-none transition focus:border-[var(--color-accent)] sm:max-w-md"
            defaultValue={search}
            name={searchParam}
            placeholder={searchPlaceholder}
            type="search"
          />
          <button
            className="shrink-0 rounded-xl border border-[var(--color-border)] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
            type="submit"
          >
            {t("Search")}
          </button>
        </form>
        <button
          aria-expanded={isOpen}
          className="self-start rounded-xl border border-[var(--color-border)] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 sm:self-center"
          onClick={onToggle}
          type="button"
        >
          {isOpen ? t("Hide filters") : t("Adjust filters")}
        </button>
      </div>

      {active.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] px-4 py-3 text-sm text-slate-600">
          {active.map(({ label, value }) => (
            <span
              className="rounded-full bg-[var(--color-accent-soft)] px-3 py-1 text-xs"
              key={label}
            >
              {t("{label}:", { label })}{" "}
              <span className="font-semibold text-slate-900">{value}</span>
            </span>
          ))}
          <button
            className="text-xs font-semibold text-[var(--color-accent)] hover:underline"
            onClick={() => show(new URLSearchParams())}
            type="button"
          >
            {t("Clear the filters")}
          </button>
        </div>
      ) : null}

      {children}
    </section>
  );
}
