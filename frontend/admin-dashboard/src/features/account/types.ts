import type { AuthRole } from "@/features/auth/types";

import type { Locale } from "@/i18n/locale";

export type Account = {
  id: number;
  email: string;
  name: string | null;
  locale: Locale;
  role: AuthRole;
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

export type UserSession = {
  id: number;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  isCurrent: boolean;
};
