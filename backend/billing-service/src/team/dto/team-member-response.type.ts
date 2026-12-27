import { Role } from '@prisma/client';

export type TeamMemberResponse = {
  id: number;
  name: string | null;
  email: string;
  role: Role;
  /** Pays for the workspace, and can close it. */
  isOwner: boolean;
  createdAt: Date;
};
