import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { getFrontendUrl } from '../config/env';

/** Names the company in the address of its portal. It opens nothing by itself. */
export function newPortalKey(): string {
  return randomBytes(12).toString('base64url');
}

/** Null when the portal of the company is closed. */
export function portalUrl({
  isPortalEnabled,
  portalKey,
}: {
  isPortalEnabled: boolean;
  portalKey: string | null;
}): string | null {
  return isPortalEnabled && portalKey
    ? `${getFrontendUrl()}/portal/${portalKey}`
    : null;
}

/** Closes what is open for a customer, or for all those of a company. */
export async function endPortalAccess(
  tx: Prisma.TransactionClient,
  where: { tenantId: number; customerId?: number },
): Promise<void> {
  await tx.portalLink.deleteMany({ where });
  await tx.portalSession.deleteMany({ where });
}
