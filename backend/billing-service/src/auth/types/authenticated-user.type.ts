import { Role } from '../role.enum';

export type AuthenticatedUser = {
  id: number;
  sessionId: number;
  tenantId: number;
  role: Role;
  tokenVersion: number;
};
