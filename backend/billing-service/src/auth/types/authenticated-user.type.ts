import { Role } from '../role.enum';

export type AuthenticatedUser = {
  id: number;
  sessionId: number;
  tenantId: number;
  role: Role;
  tokenVersion: number;
  // From the database, never from the token.
  isOwner: boolean;
  isStaff: boolean;
  /** Set while the staff reads the workspace of a company. */
  supportGrantId: number | null;
  isWorkspaceReadOnly: boolean;
};
