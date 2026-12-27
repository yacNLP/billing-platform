import { Role } from '@prisma/client';
import type { Permission } from '../../auth/permissions';

export type TeamMemberResponse = {
  /** Of the account. */
  id: number;
  name: string | null;
  email: string;
  role: Role;
  extraPermissions: Permission[];
  /** Pays for the workspace, and can close it. */
  isOwner: boolean;
  hasTwoFactor: boolean;
  /** Since when they are in this workspace. */
  createdAt: Date;
};
