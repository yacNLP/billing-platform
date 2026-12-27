import type { AuthRole, Permission } from "@/features/auth/permissions";

import type { Locale } from "@/i18n/locale";

export type Account = {
  id: number;
  email: string;
  name: string | null;
  locale: Locale;
  role: AuthRole;
  permissions: Permission[];
  twoFactor: {
    /** Whether this server offers it. */
    isAvailable: boolean;
    isEnabled: boolean;
    recoveryCodesLeft: number;
    /** The workspace asks for it: nothing opens before it is on. */
    isRequired: boolean;
  };
  isEmailVerified: boolean;
  /** Waits for its verification: the current address is still used. */
  pendingEmail: string | null;
  workspace: { id: number; name: string };
  areEmailsEnabled: boolean;
  /** Pays for RevenueOps, and is the only one who can close the workspace. */
  isOwner: boolean;
  /** Works at RevenueOps. */
  isStaff: boolean;
  /** Set during a visit of the support in this workspace. */
  supportUntil: string | null;
};

/** A company that the user can open. */
export type MyWorkspace = {
  id: number;
  name: string;
  role: AuthRole;
  isOwner: boolean;
  isCurrent: boolean;
};

export type PasswordAndCode = { currentPassword: string; code: string };

export type UserSession = {
  id: number;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  isCurrent: boolean;
};
