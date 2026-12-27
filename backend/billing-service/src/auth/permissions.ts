import { Role } from '@prisma/client';

/**
 * What a member can do beyond reading the customers, the catalog, the
 * subscriptions, the invoices and the payments, which every member can.
 */
export const PERMISSIONS = [
  /** Creates, edits and imports the customers. */
  'customers.manage',
  /** Writes to the customers: invoices, payment links, access to the portal. */
  'customers.contact',
  /** The products and the plans. */
  'catalog.manage',
  'subscriptions.manage',
  /** Creates, corrects and cancels the invoices, and sends them to the platform. */
  'invoices.manage',
  /** Records what is received and given back. */
  'payments.manage',
  /** The figures of the company, and its action center. */
  'reports.read',
  /** The accounts, and the files for the accountant. */
  'accounting.manage',
  /** The lists of customers, invoices and payments, as files. */
  'data.export',
  /** The billing jobs. */
  'jobs.run',
  /** Who did what. */
  'audit.read',
  /** Erases a customer, or hands over what is known about them. */
  'privacy.manage',
  // Only for the admins: who has one of these could give themselves the others.
  'settings.manage',
  'team.manage',
  'workspace.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ADMIN_ONLY: readonly Permission[] = [
  'settings.manage',
  'team.manage',
  'workspace.manage',
];

/** What an admin can add to the role of a member. */
export const GRANTABLE_PERMISSIONS = PERMISSIONS.filter(
  (permission) => !ADMIN_ONLY.includes(permission),
);

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ADMIN: PERMISSIONS,
  BILLING: [
    'customers.manage',
    'customers.contact',
    'catalog.manage',
    'subscriptions.manage',
    'invoices.manage',
    'payments.manage',
    'reports.read',
    'data.export',
  ],
  ACCOUNTANT: ['reports.read', 'accounting.manage', 'data.export'],
  SUPPORT: ['customers.manage', 'customers.contact'],
  USER: ['reports.read'],
};

type Rights = { role: Role; extraPermissions: string[] };

/** The added ones are read again: one that no longer exists gives nothing. */
export function permissionsOf({
  extraPermissions,
  role,
}: Rights): Permission[] {
  const own = ROLE_PERMISSIONS[role];

  return PERMISSIONS.filter(
    (permission) =>
      own.includes(permission) ||
      (GRANTABLE_PERMISSIONS.includes(permission) &&
        extraPermissions.includes(permission)),
  );
}

/** What a member has on top of the role. */
export function addedTo({ extraPermissions, role }: Rights): Permission[] {
  return GRANTABLE_PERMISSIONS.filter(
    (permission) =>
      extraPermissions.includes(permission) &&
      !ROLE_PERMISSIONS[role].includes(permission),
  );
}

/** To store. Without what the role already gives, so that a later change of role
 * takes it back. */
export function rightsOf({
  extraPermissions = [],
  role,
}: {
  role: Role;
  extraPermissions?: Permission[];
}): { role: Role; extraPermissions: Permission[] } {
  return { role, extraPermissions: addedTo({ role, extraPermissions }) };
}

/** For the audit log. */
export function describeRights(rights: Rights) {
  const permissions = addedTo(rights);

  return { role: rights.role, ...(permissions.length > 0 && { permissions }) };
}
