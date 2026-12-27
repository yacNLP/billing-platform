import { PrismaClient } from '@prisma/client';
import type { E2EClient } from './e2e-client';
import type { TestWorkspace } from './e2e-billing';

/** Fictitious, with valid check digits. */
export const SELLER = {
  companyName: 'Éditions Łódź & Cie',
  billingEmail: 'facturation@example.com',
  addressLine1: '12 rue de l’Église',
  city: 'Besançon',
  postalCode: '25000',
  country: 'FR',
  defaultCurrency: 'EUR',
  paymentTerms: 30,
  siren: '303 265 045',
  vatNumber: 'FR40303265045',
  legalForm: 'SARL',
  shareCapital: '10 000 €',
  registerCity: 'Besançon',
};

export const BUYER = {
  siren: '732829320',
  vatNumber: null,
  addressLine1: '1 place Bellecour',
  postalCode: '69002',
  city: 'Lyon',
  country: 'FR',
};

/** What an invoice needs to know about a customer. */
export const ADDRESS = {
  addressLine1: '5 rue des Essais',
  postalCode: '75011',
  city: 'Paris',
  country: 'FR',
};

/** What a company needs to issue invoices, without any VAT on them. */
export async function completeSettings(admin: E2EClient): Promise<void> {
  await admin
    .put('/tenant-settings', {
      companyName: 'Workspace',
      billingEmail: 'billing@example.com',
      ...ADDRESS,
      siren: '303265045',
      legalForm: 'EI',
      vatRegime: 'EXEMPT',
      defaultCurrency: 'EUR',
      paymentTerms: 30,
    })
    .expect(200);
}

export async function chooseVat(
  workspace: TestWorkspace,
  settings: Record<string, unknown> = {},
): Promise<void> {
  await workspace.admin
    .put('/tenant-settings', { ...SELLER, vatRegime: 'STANDARD', ...settings })
    .expect(200);
}

/**
 * Lets a test issue an invoice in the past: the numbers follow the dates, and
 * the first invoice of the subscription is of today.
 */
export async function moveLastInvoiceTo(
  subscriptionId: number,
  issuedAt: Date,
): Promise<void> {
  const prisma = new PrismaClient();
  const { tenantId } = await prisma.subscription.findUniqueOrThrow({
    where: { id: subscriptionId },
  });
  await prisma.invoice.updateMany({ where: { tenantId }, data: { issuedAt } });
  await prisma.$disconnect();
}
