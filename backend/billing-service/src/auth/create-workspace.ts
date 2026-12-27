import type { Prisma } from '@prisma/client';
import { DEFAULT_PAYMENT_TERMS_DAYS } from '../tenant-settings/payment-terms';
import { startTrial } from '../workspace-plan/trial';

export type NewWorkspace = {
  companyName: string;
  billingEmail: string;
  defaultCurrency?: string;
  offer?: string;
};

/** A company with nothing in it, on trial. Returns its id. */
export async function createWorkspace(
  tx: Prisma.TransactionClient,
  { billingEmail, companyName, defaultCurrency, offer }: NewWorkspace,
): Promise<number> {
  const { id: tenantId } = await tx.tenant.create({
    data: { name: companyName },
  });

  await tx.tenantSettings.create({
    data: {
      tenantId,
      companyName,
      billingEmail,
      addressLine1: '',
      city: '',
      postalCode: '',
      country: '',
      defaultCurrency: defaultCurrency?.toUpperCase() ?? 'EUR',
      paymentTerms: DEFAULT_PAYMENT_TERMS_DAYS,
    },
  });
  await startTrial(tx, tenantId, offer);

  return tenantId;
}

/** The one who created the workspace. */
export function ownerOf(tenantId: number) {
  return { tenantId, role: 'ADMIN', isOwner: true } as const;
}
