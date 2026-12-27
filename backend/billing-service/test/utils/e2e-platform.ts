import type { Offer } from '@prisma/client';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { TestWorkspace, unique } from './e2e-billing';
import { E2EClient } from './e2e-client';

/** Somebody who works at RevenueOps, signed in. */
export async function createStaff(
  server: Server,
  prisma: PrismaService,
): Promise<{ client: E2EClient; workspace: TestWorkspace; id: number }> {
  const workspace = await TestWorkspace.create(server);
  // As the script does: no route of the API can.
  const { id } = await prisma.user.update({
    where: { email: workspace.email },
    data: { isStaff: true },
  });

  return { client: workspace.admin, workspace, id };
}

export function offerBody(overrides: Record<string, unknown> = {}) {
  return {
    code: `offer-${unique()}`,
    name: 'Starter',
    description: 'Pour débuter',
    descriptionEn: 'To begin',
    amount: 2900,
    currency: 'EUR',
    interval: 'MONTH',
    trialDays: 14,
    maxCustomers: null,
    maxMembers: null,
    isPublic: true,
    position: 0,
    ...overrides,
  };
}

export async function createOffer(
  staff: E2EClient,
  overrides: Record<string, unknown> = {},
): Promise<Offer> {
  const res = await staff
    .post('/platform/offers', offerBody(overrides))
    .expect(201);

  return res.body as Offer;
}

/** The other tests sign up without a trial nor a limit. */
export async function hideOffers(prisma: PrismaService): Promise<void> {
  await prisma.offer.updateMany({ data: { isPublic: false } });
}

export async function tenantIdOf(
  prisma: PrismaService,
  email: string,
): Promise<number> {
  const { tenantId } = await prisma.user.findUniqueOrThrow({
    where: { email },
  });

  return tenantId;
}
