import { applyDecorators } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Equals } from 'class-validator';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';

/**
 * The version of the terms of service that a company accepts. Change it with
 * their text, in the dashboard: src/features/legal/documents.ts.
 */
export const TERMS_VERSION = 'draft-2026-12-28';

/** The version that was on the screen: another one was not read. */
export const IsCurrentTerms = () =>
  applyDecorators(
    Equals(TERMS_VERSION, {
      message: 'Read and accept the current terms of service first',
    }),
  );

/** Keeps the proof. The first acceptance of a version is the one that counts. */
export async function acceptTerms(
  tx: Prisma.TransactionClient,
  {
    tenantId,
    userId,
    version,
  }: { tenantId: number; userId: number; version: string },
): Promise<void> {
  const { email } = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true },
  });
  const { count } = await tx.termsAcceptance.createMany({
    data: [{ tenantId, userId, acceptedBy: email, version }],
    skipDuplicates: true,
  });

  if (count > 0) {
    await tx.auditLog.create({
      data: {
        tenantId,
        actorUserId: userId,
        action: AuditLogAction.TermsAccepted,
        entityType: AuditLogEntityType.Workspace,
        entityId: tenantId,
        metadata: { version },
      },
    });
  }
}
