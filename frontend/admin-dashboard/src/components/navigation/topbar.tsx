"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { useGetAccountQuery } from "@/features/account/account-api";
import { WorkspaceSwitcher } from "@/features/account/components/workspace-switcher";
import { roleLabels } from "@/features/auth/permissions";
import { LogoutButton } from "@/features/auth/components/logout-button";
import { getNavigationItemByPath } from "@/lib/navigation";
import { selectAuthSession } from "@/features/auth/selectors";
import { useAppSelector } from "@/store/hooks";

export function Topbar() {
  const { t } = useI18n();
  const pathname = usePathname();
  const currentItem = getNavigationItemByPath(pathname);
  const sectionTitle = t(currentItem?.label ?? "Admin");
  const session = useAppSelector(selectAuthSession);
  const { data: account } = useGetAccountQuery();

  return (
    <header className="rounded-[2rem] border border-[var(--color-border)] bg-white/95 px-5 py-4 shadow-[0_18px_50px_rgba(15,23,42,0.06)] backdrop-blur">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--color-accent)]">
            {t("Current section")}
          </p>
          {/* Derive the title from navigation config so the shell stays consistent. */}
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
            {sectionTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {session ? (
            <Link
              className="max-w-72 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 transition hover:border-slate-300"
              href="/account"
            >
              <span className="sr-only">{t("My account")}</span>
              <p className="truncate text-xs font-medium text-[var(--color-text-subtle)]">
                {account?.workspace.name ?? t("Workspace")} ·{" "}
                {t(roleLabels[session.role].name)}
              </p>
              <p className="truncate text-sm font-semibold text-slate-950">
                {account?.name ?? account?.email ?? t("My account")}
              </p>
            </Link>
          ) : null}
          {account && !account.supportUntil ? <WorkspaceSwitcher /> : null}
          <LogoutButton />
        </div>
      </div>
    </header>
  );
}
