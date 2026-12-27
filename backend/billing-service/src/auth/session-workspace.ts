import type { Prisma } from '@prisma/client';

/**
 * The workspace that a session is in. A session opened by an older version does
 * not say it: its user had only one.
 */
export function workspaceOf(session: {
  tenantId: number | null;
  user: { tenantId: number };
}): number {
  return session.tenantId ?? session.user.tenantId;
}

/** The session goes to a workspace of the user, and the next one starts there. */
export async function enterWorkspace(
  tx: Prisma.TransactionClient,
  {
    sessionId,
    tenantId,
    userId,
  }: { sessionId: number; tenantId: number; userId: number },
): Promise<void> {
  await tx.user.update({ where: { id: userId }, data: { tenantId } });
  await tx.userSession.update({
    where: { id: sessionId, userId },
    data: { tenantId },
  });
}
