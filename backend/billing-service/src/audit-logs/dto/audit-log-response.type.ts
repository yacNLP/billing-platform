import { Prisma } from '@prisma/client';

export type AuditLogResponse = {
  id: number;
  action: string;
  entityType: string;
  entityId: number | null;
  metadata: Prisma.JsonValue;
  actorUserId: number | null;
  /** Null for the automatic work, and for what a customer does. */
  actor: { name: string | null; email: string } | null;
  createdAt: Date;
};
