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

export async function chooseVat(
  workspace: TestWorkspace,
  settings: Record<string, unknown> = {},
): Promise<void> {
  await workspace.admin
    .put('/tenant-settings', { ...SELLER, vatRegime: 'STANDARD', ...settings })
    .expect(200);
}
