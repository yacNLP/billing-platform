import {
  OperationCategory,
  VatRegime,
  VatTreatment,
  type Prisma,
} from '@prisma/client';
import type { DocumentSnapshot, Party } from '../invoices/invoice-snapshot';

/** What prevents an issued document from being an electronic invoice. */
export type MissingItem =
  | 'SNAPSHOT'
  | 'CURRENCY'
  | 'VAT_REGIME'
  | 'VAT_RATE'
  | 'MIXED_ABROAD'
  | 'NUMBER'
  | 'SELLER_SIREN'
  | 'SELLER_ADDRESS'
  | 'SELLER_VAT_NUMBER'
  | 'BUYER_SIREN'
  | 'BUYER_ADDRESS'
  | 'BUYER_VAT_NUMBER'
  | 'PRICE'
  | 'ELECTRONIC_ADDRESS';

/** The rates that the French platforms accept, in basis points. */
const VAT_RATES = [
  2000, 1960, 2060, 1000, 850, 920, 960, 700, 550, 210, 175, 105, 90,
];

type Checked = {
  number: string;
  currency: string;
  snapshot: Prisma.JsonValue | DocumentSnapshot | null;
  lines: { vatRate: number | null; amount: number }[];
};

/**
 * Checks the frozen data of a document. What is missing cannot be added to it
 * any more: it takes a credit note, then a new invoice.
 */
export function missingItems({
  number,
  currency,
  snapshot: stored,
  lines,
}: Checked): MissingItem[] {
  const snapshot = stored as DocumentSnapshot | null;

  if (!snapshot || lines.length === 0) {
    return ['SNAPSHOT'];
  }

  const { buyer, vatRegime, vatTreatment } = snapshot;
  const isTaxed =
    vatRegime === VatRegime.STANDARD && vatTreatment === VatTreatment.DOMESTIC;
  const items = itemsOf([
    ['NUMBER', !/^[A-Za-z0-9+\-_/]{1,35}$/.test(number)],
    // Another one needs the VAT in euros too, at an official rate.
    ['CURRENCY', currency !== 'EUR'],
    // The standard has no price of zero, nor under it.
    ['PRICE', lines.some(({ amount }) => amount <= 0)],
    [
      'VAT_RATE',
      isTaxed && lines.some(({ vatRate }) => !VAT_RATES.includes(vatRate ?? 0)),
    ],
    [
      // Goods and services have not the same code, and a line does not say.
      'MIXED_ABROAD',
      vatRegime === VatRegime.STANDARD &&
        vatTreatment === VatTreatment.REVERSE_CHARGE &&
        snapshot.operationCategory === OperationCategory.MIXED,
    ],
    ['BUYER_SIREN', !buyer.siren && (!buyer.country || buyer.country === 'FR')],
    ['BUYER_ADDRESS', !hasAddress(buyer)],
    [
      'BUYER_VAT_NUMBER',
      vatRegime === VatRegime.STANDARD &&
        vatTreatment === VatTreatment.REVERSE_CHARGE &&
        !buyer.vatNumber,
    ],
  ]);

  return [...missingFromSeller(snapshot), ...items];
}

type Seller = Pick<DocumentSnapshot, 'seller' | 'vatRegime'>;

/** What the settings of a company lack, before it issues anything. */
export function missingFromSeller({
  seller,
  vatRegime,
}: Seller): MissingItem[] {
  return itemsOf([
    ['VAT_REGIME', vatRegime === null],
    ['SELLER_SIREN', !seller.siren],
    ['SELLER_ADDRESS', !hasAddress(seller)],
    [
      'SELLER_VAT_NUMBER',
      vatRegime === VatRegime.STANDARD && !seller.vatNumber,
    ],
  ]);
}

function itemsOf(problems: [MissingItem, boolean][]): MissingItem[] {
  return problems.filter(([, isMissing]) => isMissing).map(([item]) => item);
}

function hasAddress(party: Party): boolean {
  return Boolean(
    party.addressLine1 &&
    party.postalCode &&
    party.city &&
    /^[A-Z]{2}$/.test(party.country ?? ''),
  );
}

/** A number can have a slash, unlike a file name. */
export const xmlNameOf = (number: string) =>
  `${number.replace(/\//g, '_')}.xml`;
