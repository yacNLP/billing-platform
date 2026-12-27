import type { AuthRole } from "@/features/auth/types";

export type Locale = "fr" | "en";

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
};

export type UserSession = {
  id: number;
  userAgent: string | null;
  createdAt: string;
  lastUsedAt: string;
  isCurrent: boolean;
};
