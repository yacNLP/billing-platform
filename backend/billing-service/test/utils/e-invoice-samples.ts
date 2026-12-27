import type { PrintedDocument } from '../../src/invoices/document-pdf';
import type { DocumentSnapshot } from '../../src/invoices/invoice-snapshot';
import { creditTotals, totalsOf } from '../../src/invoices/invoice-tax';
import type { Routing } from '../../src/e-invoicing/cii';
import {
  CollectedAmount,
  renderCollected,
} from '../../src/e-invoicing/lifecycle';

/** Fictitious companies, with valid check digits. */
export const SNAPSHOT: DocumentSnapshot = {
  locale: 'fr',
  seller: {
    name: 'Éditions Łódź & Cie',
    email: 'facturation@example.com',
    phone: '01 02 03 04 05',
    addressLine1: '12 rue de l’Église',
    addressLine2: null,
    postalCode: '25000',
    city: 'Besançon',
    country: 'FR',
    siren: '303265045',
    vatNumber: 'FR40303265045',
    legalForm: 'SARL',
    shareCapital: '10 000 €',
    registerCity: 'Besançon',
    taxId: null,
  },
  buyer: {
    name: 'Client <Test> "SAS"',
    email: 'achats@example.com',
    phone: null,
    addressLine1: '1 place Bellecour',
    addressLine2: 'Bâtiment B',
    postalCode: '69002',
    city: 'Lyon',
    country: 'FR',
    siren: '732829320',
    vatNumber: 'FR44732829320',
  },
  vatRegime: 'STANDARD',
  vatTreatment: 'DOMESTIC',
  isVatOnDebits: false,
  operationCategory: 'SERVICES',
  latePaymentTerms: null,
  footer: 'Merci de votre confiance.',
};

const GERMAN = {
  ...SNAPSHOT.buyer,
  name: 'Käufer GmbH',
  addressLine1: 'Musterstraße 1',
  postalCode: '10115',
  city: 'Berlin',
  country: 'DE',
  siren: null,
  vatNumber: 'DE123456788',
};
const SWISS = {
  ...GERMAN,
  name: 'Acheteur SA',
  postalCode: '1200',
  city: 'Genève',
  country: 'CH',
  vatNumber: null,
};

type Line = [
  quantity: number,
  unitAmount: number,
  vatRate: number,
  discountAmount?: number,
];

export function invoiceOf(
  snapshot: Partial<DocumentSnapshot> = {},
  lines: Line[] = [[1, 9900, 2000]],
): PrintedDocument {
  const written = lines.map(
    ([quantity, unitAmount, vatRate, discountAmount = 0], index) => ({
      description: `Offre ${index + 1}, du 01/12/2026 au 31/12/2026`,
      quantity,
      unitAmount,
      discountAmount,
      amount: quantity * unitAmount - discountAmount,
      vatRate,
    }),
  );

  return {
    kind: 'invoice',
    number: 'INV-1-000042',
    issuedAt: new Date('2026-12-01T10:00:00Z'),
    dueAt: new Date('2026-12-31T10:00:00Z'),
    periodStart: new Date('2026-12-01T00:00:00Z'),
    periodLastDay: new Date('2026-12-31T23:59:59Z'),
    currency: 'EUR',
    snapshot: { ...SNAPSHOT, ...snapshot },
    lines: written,
    totals: totalsOf(written),
  };
}

/** The second of two credits, whose tax is a difference of roundings. */
export function creditNoteOf(
  snapshot: Partial<DocumentSnapshot> = {},
  vatRate = 2000,
): PrintedDocument {
  const [earlier, credited] = [333, 334].map((amount) => ({
    description: 'Offre 1, du 01/12/2026 au 31/12/2026',
    quantity: null,
    unitAmount: null,
    discountAmount: 0,
    amount,
    vatRate,
  }));

  return {
    kind: 'creditNote',
    number: 'CN-1-000003',
    issuedAt: new Date('2026-12-15T10:00:00Z'),
    reason: 'Geste commercial',
    invoiceNumber: 'INV-1-000042',
    invoiceIssuedAt: new Date('2026-12-01T10:00:00Z'),
    periodStart: new Date('2026-12-01T00:00:00Z'),
    periodLastDay: new Date('2026-12-31T23:59:59Z'),
    currency: 'EUR',
    snapshot: { ...SNAPSHOT, ...snapshot },
    lines: [credited],
    totals: creditTotals([earlier], [credited]),
  };
}

export const FRENCH_ROUTING: Routing = {
  seller: { scheme: '0225', value: '303265045' },
  buyer: { scheme: '0225', value: '732829320' },
};
export const FOREIGN_ROUTING: Routing = {
  ...FRENCH_ROUTING,
  buyer: { scheme: 'EM', value: 'achats@example.com' },
};

/** Every case that RevenueOps can issue. */
export const SAMPLES: Record<string, [PrintedDocument, Routing]> = {
  services: [invoiceOf(), FRENCH_ROUTING],
  'several-rates': [
    invoiceOf({ latePaymentTerms: 'Escompte de 1 % sous 8 jours.' }, [
      [3, 3333, 2000],
      [1, 1999, 550],
      [7, 101, 1000],
      [2, 777, 2000],
    ]),
    FRENCH_ROUTING,
  ],
  discounted: [
    invoiceOf({}, [
      [5, 2000, 2000, 1001],
      [1, 9900, 2000],
    ]),
    FRENCH_ROUTING,
  ],
  goods: [invoiceOf({ operationCategory: 'GOODS' }), FRENCH_ROUTING],
  'mixed-on-debits': [
    invoiceOf({ operationCategory: 'MIXED', isVatOnDebits: true }),
    FRENCH_ROUTING,
  ],
  exempt: [
    invoiceOf(
      {
        vatRegime: 'EXEMPT',
        seller: { ...SNAPSHOT.seller, vatNumber: null },
      },
      [[1, 9900, 0]],
    ),
    FRENCH_ROUTING,
  ],
  'reverse-charge': [
    invoiceOf({ vatTreatment: 'REVERSE_CHARGE', buyer: GERMAN, locale: 'en' }, [
      [1, 9900, 0],
    ]),
    FOREIGN_ROUTING,
  ],
  'goods-in-eu': [
    invoiceOf(
      {
        vatTreatment: 'REVERSE_CHARGE',
        buyer: GERMAN,
        operationCategory: 'GOODS',
      },
      [[1, 9900, 0]],
    ),
    FOREIGN_ROUTING,
  ],
  'outside-eu': [
    invoiceOf({ vatTreatment: 'OUTSIDE_EU', buyer: SWISS }, [[1, 9900, 0]]),
    FOREIGN_ROUTING,
  ],
  'credit-note': [creditNoteOf(), FRENCH_ROUTING],
  'credit-note-goods-in-eu': [
    creditNoteOf(
      {
        vatTreatment: 'REVERSE_CHARGE',
        buyer: GERMAN,
        operationCategory: 'GOODS',
      },
      0,
    ),
    FOREIGN_ROUTING,
  ],
};

/** A payment on an invoice, then a part of it given back. */
export const COLLECTED_SAMPLES: Record<string, string> = {
  collected: collected([
    { vatRate: 2000, amount: 11880 },
    { vatRate: 550, amount: 2109 },
  ]),
  'given-back': collected([{ vatRate: 2000, amount: -5000 }]),
};

function collected(amounts: CollectedAmount[]): string {
  return renderCollected(invoiceOf(), FRENCH_ROUTING, {
    amounts,
    collectedAt: new Date('2026-12-20T00:00:00Z'),
    depositedAt: new Date('2026-12-01T10:05:00Z'),
    now: new Date('2026-12-21T09:30:15Z'),
  });
}
