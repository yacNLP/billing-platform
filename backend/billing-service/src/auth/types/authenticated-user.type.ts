import type { Role } from '@prisma/client';
import type { Permission } from '../permissions';

export type AuthenticatedUser = {
  id: number;
  sessionId: number;
  tenantId: number;
  tokenVersion: number;
  // From the database, never from the token.
  role: Role;
  permissions: Permission[];
  isOwner: boolean;
  isStaff: boolean;
  hasTwoFactor: boolean;
  /** Set while the staff reads the workspace of a company. */
  supportGrantId: number | null;
  isWorkspaceReadOnly: boolean;
  /** The workspace asks for it, whatever the user did. */
  isTwoFactorRequired: boolean;
};
