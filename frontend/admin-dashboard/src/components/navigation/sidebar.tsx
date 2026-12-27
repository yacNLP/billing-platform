"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { useGetAccountQuery } from "@/features/account/account-api";
import { selectAuthSession } from "@/features/auth/selectors";
import { useAppSelector } from "@/store/hooks";

import { getNavigationForRole, isNavigationItemActive } from "@/lib/navigation";

const navigationGroups: { label: MessageKey; itemIds: string[] }[] = [
  {
    label: "Overview",
    itemIds: ["dashboard"],
  },
  {
    label: "Catalog",
    itemIds: ["customers", "products", "plans"],
  },
  {
    label: "Billing operations",
    itemIds: ["subscriptions", "invoices", "payments"],
  },
  {
    label: "Analysis",
    itemIds: ["reports", "accounting"],
  },
  {
    label: "Automation",
    itemIds: ["revenue-actions", "admin-jobs"],
  },
  {
    label: "Workspace",
    itemIds: ["team", "audit-logs", "settings"],
  },
  {
    label: "Internal administration",
    itemIds: ["platform-workspaces", "platform-offers", "platform-actions"],
  },
];

const navigationIconMap: Record<string, string> = {
  accounting: "CP",
  "admin-jobs": "AJ",
  "audit-logs": "AL",
  customers: "CU",
  dashboard: "DB",
  invoices: "IN",
  payments: "PA",
  plans: "PL",
  "platform-actions": "JO",
  "platform-offers": "OF",
  "platform-workspaces": "CO",
  products: "PR",
  reports: "RP",
  "revenue-actions": "AC",
  settings: "SE",
  subscriptions: "SU",
  team: "TE",
};

export function Sidebar() {
  const { t } = useI18n();
  const pathname = usePathname();
  const session = useAppSelector(selectAuthSession);
  const { data: account } = useGetAccountQuery();
  const navigationItems = getNavigationForRole(
    session?.role,
    account?.isStaff && !account.supportUntil,
  );
  // On a small screen, the menu is folded above the page.
  const [isOpen, setIsOpen] = useState(false);

  return (
    <aside className="w-full rounded-[2rem] border border-slate-800/80 bg-[var(--color-sidebar)] p-3 shadow-[0_24px_80px_rgba(15,23,42,0.18)] lg:p-5 lg:sticky lg:top-6 lg:w-72 lg:self-start">
      <div className="flex items-center justify-between gap-3 rounded-[1.5rem] border border-white/10 bg-white/[0.04] p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--color-accent)] text-sm font-semibold tracking-tight text-white shadow-[0_12px_30px_rgba(79,70,229,0.32)]">
            RO
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-white">
              {t("RevenueOps")}
            </p>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-slate-400">
              {t("Admin console")}
            </p>
          </div>
        </div>
        <button
          aria-controls="admin-navigation"
          aria-expanded={isOpen}
          className="rounded-xl border border-white/20 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/10 lg:hidden"
          onClick={() => setIsOpen((current) => !current)}
          type="button"
        >
          {isOpen ? t("Close menu") : t("Menu")}
        </button>
      </div>

      <nav
        aria-label={t("Admin navigation")}
        className={`mt-5 space-y-5 lg:block ${isOpen ? "block" : "hidden"}`}
        id="admin-navigation"
      >
        {navigationGroups.map((group) => {
          const items = group.itemIds
            .map((itemId) => navigationItems.find((item) => item.id === itemId))
            .filter((item) => item !== undefined);

          if (items.length === 0) {
            return null;
          }

          return (
            <div key={group.label}>
              <p className="px-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
                {t(group.label)}
              </p>
              <ul className="mt-2 space-y-1">
                {items.map((item) => {
                  const isActive = isNavigationItemActive(pathname, item.path);

                  return (
                    <li key={item.id}>
                      <Link
                        aria-current={isActive ? "page" : undefined}
                        className={[
                          "flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-sm font-medium transition",
                          isActive
                            ? "border-blue-400/30 bg-white text-slate-950 shadow-[0_14px_34px_rgba(15,23,42,0.18)]"
                            : "border-transparent text-slate-300 hover:border-white/10 hover:bg-white/[0.06] hover:text-white",
                        ].join(" ")}
                        href={item.path}
                        onClick={() => setIsOpen(false)}
                      >
                        <span
                          className={[
                            "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[0.65rem] font-semibold",
                            isActive
                              ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                              : "bg-white/[0.06] text-slate-400",
                          ].join(" ")}
                        >
                          {navigationIconMap[item.id]}
                        </span>
                        <span>{t(item.label)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
