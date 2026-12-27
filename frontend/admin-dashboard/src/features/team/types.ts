import type { AuthRole, Permission } from "@/features/auth/permissions";

/** A role, and what is added to it. */
export type Access = {
  role: AuthRole;
  extraPermissions: Permission[];
};

export type TeamMember = Access & {
  id: number;
  name: string | null;
  email: string;
  isOwner: boolean;
  hasTwoFactor: boolean;
  createdAt: string;
};

export type Invitation = Access & {
  id: number;
  email: string;
  sentAt: string;
  expiresAt: string;
  isExpired: boolean;
};

/** The link is set only when the server sends no email. */
export type SentInvitation = Invitation & { link: string | null };

export type CreateInvitationRequest = Access & { email: string };

export type UpdateTeamMemberRoleRequest = Access & { id: number };
