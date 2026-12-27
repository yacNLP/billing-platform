import { Role } from '@prisma/client';

export type TeamMemberResponse = {
  id: number;
  name: string | null;
  email: string;
  role: Role;
  createdAt: Date;
};
