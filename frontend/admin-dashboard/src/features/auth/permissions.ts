import type { MessageKey } from "@/i18n/create-i18n";

export const AUTH_ROLES = [
  "ADMIN",
  "BILLING",
  "ACCOUNTANT",
  "SUPPORT",
  "USER",
] as const;

export type AuthRole = (typeof AUTH_ROLES)[number];

/** Checked by the API: here, they only decide what is shown. */
export type Permission =
  | "customers.manage"
  | "customers.contact"
  | "catalog.manage"
  | "subscriptions.manage"
  | "invoices.manage"
  | "payments.manage"
  | "reports.read"
  | "accounting.manage"
  | "data.export"
  | "jobs.run"
  | "audit.read"
  | "privacy.manage"
  | "settings.manage"
  | "team.manage"
  | "workspace.manage";

export const roleLabels: Record<
  AuthRole,
  { name: MessageKey; description: MessageKey }
> = {
  ADMIN: {
    name: "Administrator",
    description: "Does everything, the team and the settings included.",
  },
  BILLING: {
    name: "Billing",
    description:
      "Manages the customers, the catalog, the subscriptions, the invoices and the payments.",
  },
  ACCOUNTANT: {
    name: "Accountant",
    description:
      "Reads everything, exports the accounts and the lists. Changes no invoice.",
  },
  SUPPORT: {
    name: "Customer support",
    description:
      "Edits the customers, and sends them their invoices and links. Does not see the figures of the company.",
  },
  USER: {
    name: "Read-only",
    description: "Reads everything, and changes nothing.",
  },
};

/** What an admin can add to a role, with the roles that already have it. */
export const grantablePermissions: {
  permission: Permission;
  label: MessageKey;
  roles: AuthRole[];
}[] = [
  {
    permission: "customers.manage",
    label: "Create and edit the customers",
    roles: ["BILLING", "SUPPORT"],
  },
  {
    permission: "customers.contact",
    label: "Send the invoices, the payment links and the access to the portal",
    roles: ["BILLING", "SUPPORT"],
  },
  {
    permission: "catalog.manage",
    label: "Manage the products and the plans",
    roles: ["BILLING"],
  },
  {
    permission: "subscriptions.manage",
    label: "Manage the subscriptions",
    roles: ["BILLING"],
  },
  {
    permission: "invoices.manage",
    label: "Create the invoices and the credit notes",
    roles: ["BILLING"],
  },
  {
    permission: "payments.manage",
    label: "Record the payments and the refunds",
    roles: ["BILLING"],
  },
  {
    permission: "reports.read",
    label: "See the figures of the company",
    roles: ["BILLING", "ACCOUNTANT", "USER"],
  },
  {
    permission: "accounting.manage",
    label: "Export the accounting entries",
    roles: ["ACCOUNTANT"],
  },
  {
    permission: "data.export",
    label: "Export the lists of customers, invoices and payments",
    roles: ["BILLING", "ACCOUNTANT"],
  },
  { permission: "jobs.run", label: "Run the billing jobs", roles: [] },
  { permission: "audit.read", label: "Read the audit logs", roles: [] },
  {
    permission: "privacy.manage",
    label: "Export, anonymize or delete the data of a customer",
    roles: [],
  },
];
