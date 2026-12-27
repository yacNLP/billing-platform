import type { AuthRole } from "@/features/auth/types";

export type TeamMember = {
  id: number;
  name: string | null;
  email: string;
  role: AuthRole;
  isOwner: boolean;
  createdAt: string;
};

export type Invitation = {
  id: number;
  email: string;
  role: AuthRole;
  sentAt: string;
  expiresAt: string;
  isExpired: boolean;
};

/** The link is set only when the server sends no email. */
export type SentInvitation = Invitation & { link: string | null };

export type CreateInvitationRequest = {
  email: string;
  role: AuthRole;
};

export type UpdateTeamMemberRoleRequest = {
  id: number;
  role: AuthRole;
};
