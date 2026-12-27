"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { AccountActions } from "@/components/navigation/account-actions";
import { useI18n } from "@/i18n/i18n";
import { useGetAccountQuery } from "@/features/account/account-api";
import { roleLabels } from "@/features/auth/permissions";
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
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-600">
            {account?.workspace.name ?? t("Workspace")}
          </p>
          {/* The same words as the menu. */}
          <h1 className="text-xl font-semibold tracking-tight text-slate-950">
            {sectionTitle}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {session ? (
            <Link
              className="block max-w-40 sm:max-w-72 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 transition hover:border-slate-300"
              href="/account"
            >
              <span className="sr-only">{t("My account")}</span>
              <p className="truncate text-xs font-medium text-[var(--color-text-subtle)]">
                {t(roleLabels[session.role].name)}
              </p>
              <p className="truncate text-sm font-semibold text-slate-950">
                {account?.name ?? account?.email ?? t("My account")}
              </p>
            </Link>
          ) : null}
          <div className="hidden items-center gap-3 sm:flex">
            <AccountActions />
          </div>
        </div>
      </div>
    </header>
  );
}
