import type { AuthRole } from "@/features/auth/types";
import type { MessageKey } from "@/i18n/create-i18n";

export type AdminNavigationItem = {
  id: string;
  label: MessageKey;
  path: string;
  roles?: AuthRole[];
  /** Internal to RevenueOps. */
  isStaffOnly?: boolean;
};

// Single source of truth for admin navigation.
export const adminNavigation: AdminNavigationItem[] = [
  { id: "dashboard", label: "Dashboard", path: "/dashboard" },
  { id: "customers", label: "Customers", path: "/customers" },
  { id: "products", label: "Products", path: "/products" },
  { id: "plans", label: "Plans", path: "/plans" },
  { id: "subscriptions", label: "Subscriptions", path: "/subscriptions" },
  { id: "invoices", label: "Invoices", path: "/invoices" },
  { id: "payments", label: "Payments", path: "/payments" },
  { id: "reports", label: "Reports", path: "/reports" },
  {
    id: "accounting",
    label: "Accounting",
    path: "/accounting",
    roles: ["ADMIN"],
  },
  { id: "revenue-actions", label: "Action Center", path: "/revenue-actions" },
  {
    id: "admin-jobs",
    label: "Admin Jobs",
    path: "/admin-jobs",
    roles: ["ADMIN"],
  },
  { id: "team", label: "Team", path: "/team", roles: ["ADMIN"] },
  {
    id: "audit-logs",
    label: "Audit Logs",
    path: "/audit-logs",
    roles: ["ADMIN"],
  },
  // Opened from the settings.
  {
    id: "workspace-plan",
    label: "RevenueOps subscription",
    path: "/settings/plan",
  },
  { id: "settings", label: "Settings", path: "/settings" },
  // Opened from the top bar.
  { id: "account", label: "My account", path: "/account" },
  {
    id: "platform-workspaces",
    label: "Companies",
    path: "/platform/workspaces",
    isStaffOnly: true,
  },
  {
    id: "platform-offers",
    label: "RevenueOps offers",
    path: "/platform/offers",
    isStaffOnly: true,
  },
  {
    id: "platform-actions",
    label: "Journal",
    path: "/platform/actions",
    isStaffOnly: true,
  },
];

export function isNavigationItemActive(
  currentPathname: string,
  itemPath: string,
) {
  if (itemPath === "/dashboard") {
    return currentPathname === itemPath;
  }

  return (
    currentPathname === itemPath || currentPathname.startsWith(`${itemPath}/`)
  );
}

export function getNavigationItemByPath(pathname: string) {
  return adminNavigation.find((item) =>
    isNavigationItemActive(pathname, item.path),
  );
}

export function canAccessNavigationItem(
  item: AdminNavigationItem,
  role?: AuthRole,
) {
  if (!item.roles) {
    return true;
  }

  return role ? item.roles.includes(role) : false;
}

export function getNavigationForRole(role?: AuthRole, isStaff = false) {
  return adminNavigation.filter(
    (item) =>
      canAccessNavigationItem(item, role) && (isStaff || !item.isStaffOnly),
  );
}
