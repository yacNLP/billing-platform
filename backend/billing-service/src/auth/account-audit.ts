import type { Prisma, User } from '@prisma/client';
import type { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';

/**
 * What happens to an account, also while nobody is signed in. Written in the
 * workspace that the user was in the last time.
 */
export async function auditAccount(
  tx: Prisma.TransactionClient,
  user: Pick<User, 'id' | 'tenantId' | 'email'>,
  action: AuditLogAction,
  metadata: Prisma.InputJsonObject = {},
): Promise<void> {
  await tx.auditLog.create({
    data: {
      tenantId: user.tenantId,
      actorUserId: user.id,
      action,
      entityType: AuditLogEntityType.Auth,
      entityId: user.id,
      metadata: { email: user.email, ...metadata },
    },
  });
}
