import { OperationCategory, VatRegime, VatTreatment } from '@prisma/client';
import { minorUnitDigits } from '../common/currencies';
import { LABELS, PrintedDocument } from '../invoices/document-pdf';
import type { DocumentSnapshot, Party } from '../invoices/invoice-snapshot';
import { element } from './xml';

/** The address of a party in the directory of the platforms. */
export type ElectronicAddress = { scheme: string; value: string };

export type Routing = { seller: ElectronicAddress; buyer: ElectronicAddress };

/** B2B goes through the platforms. B2BINT is only declared by the platform. */
export type Processing = 'B2B' | 'B2BINT';

const NAMESPACES = {
  'xmlns:rsm': 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
  'xmlns:ram':
    'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
  'xmlns:qdt': 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
  'xmlns:udt': 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
};
const EN16931 = 'urn:cen.eu:en16931:2017';
export const INVOICE_TYPE = '380';
export const CREDIT_NOTE_TYPE = '381';
const SIREN_SCHEME = '0002';
/** One, without a more precise unit. */
const UNIT = 'C62';
/** A price reduction, in the list UNTDID 5189. */
const DISCOUNT = '95';

/** The framework of an invoice that is not paid yet. */
const FRAMEWORKS: Record<OperationCategory, string> = {
  SERVICES: 'S1',
  GOODS: 'B1',
  MIXED: 'M1',
};

type VatCategory = { code: string; reason?: string; reasonCode?: string };

/**
 * The document in the UN/CEFACT CII syntax, with the profile of the European
 * standard EN 16931 and the French rules of XP Z12-012. Only for a document
 * without missing items, see readiness.ts.
 *
 * It comes from the frozen data alone, so it always says the same as the PDF.
 */
export function renderCii(document: PrintedDocument, routing: Routing): string {
  const { snapshot } = document;
  const root = element(
    'rsm:CrossIndustryInvoice',
    [
      element('rsm:ExchangedDocumentContext', [
        element('ram:BusinessProcessSpecifiedDocumentContextParameter', [
          element('ram:ID', FRAMEWORKS[snapshot.operationCategory]),
        ]),
        element('ram:GuidelineSpecifiedDocumentContextParameter', [
          element('ram:ID', EN16931),
        ]),
      ]),
      element('rsm:ExchangedDocument', [
        element('ram:ID', document.number),
        element('ram:TypeCode', typeCodeOf(document)),
        element('ram:IssueDateTime', [dateTime(document.issuedAt)]),
        ...notesOf(document),
      ]),
      element('rsm:SupplyChainTradeTransaction', [
        ...linesOf(document),
        element('ram:ApplicableHeaderTradeAgreement', [
          seller(snapshot, routing.seller),
          buyer(snapshot, routing.buyer),
        ]),
        delivery(document) ?? '<ram:ApplicableHeaderTradeDelivery/>',
        settlement(document),
      ]),
    ],
    NAMESPACES,
  );

  return `<?xml version="1.0" encoding="UTF-8"?>\n${root}`;
}

export function typeCodeOf({ kind }: Pick<PrintedDocument, 'kind'>): string {
  return kind === 'invoice' ? INVOICE_TYPE : CREDIT_NOTE_TYPE;
}

/** A French company has a SIREN. Without one, the buyer is abroad. */
export function processingOf({ buyer }: DocumentSnapshot): Processing {
  return buyer.siren ? 'B2B' : 'B2BINT';
}

/** Whether the VAT is due when the customer pays, and so must be declared. */
export function isVatDueOnPayment(snapshot: DocumentSnapshot): boolean {
  return (
    snapshot.vatRegime === VatRegime.STANDARD &&
    snapshot.vatTreatment === VatTreatment.DOMESTIC &&
    snapshot.operationCategory !== OperationCategory.GOODS &&
    !snapshot.isVatOnDebits
  );
}

function notesOf(document: PrintedDocument): (string | null)[] {
  const { snapshot } = document;
  const { seller } = snapshot;
  const labels = LABELS[snapshot.locale];
  // The terms of the company are one text, whatever it talks about.
  const terms = snapshot.latePaymentTerms;
  const legalForm = [
    seller.legalForm,
    seller.shareCapital && labels.capital(seller.shareCapital),
  ];
  const notes: [string, string | null][] = [
    ['REG', legalForm.filter(Boolean).join(' ')],
    [
      'ABL',
      seller.registerCity && seller.siren
        ? labels.register(seller.registerCity, seller.siren)
        : null,
    ],
    ['AAI', document.kind === 'invoice' ? (snapshot.terms ?? null) : null],
    ['AAI', [snapshot.look?.note, snapshot.footer].filter(Boolean).join('\n')],
    ['PMT', labels.recoveryCharge],
    ['PMD', terms ?? labels.latePenalties],
    ['AAB', terms ?? labels.noDiscount],
    ['SUR', document.kind === 'creditNote' ? document.reason : null],
    ['BAR', processingOf(snapshot)],
  ];

  return notes.map(
    ([code, content]) =>
      content &&
      element('ram:IncludedNote', [
        element('ram:Content', content),
        element('ram:SubjectCode', code),
      ]),
  );
}

function linesOf({
  lines,
  currency,
  snapshot,
}: PrintedDocument): (string | null)[] {
  return lines.map((line, index) =>
    element('ram:IncludedSupplyChainTradeLineItem', [
      element('ram:AssociatedDocumentLineDocument', [
        element('ram:LineID', String(index + 1)),
      ]),
      element('ram:SpecifiedTradeProduct', [
        element('ram:Name', line.description),
      ]),
      element('ram:SpecifiedLineTradeAgreement', [
        element('ram:NetPriceProductTradePrice', [
          // A credit note credits a part of a line, without its quantity.
          element(
            'ram:ChargeAmount',
            decimal(line.unitAmount ?? line.amount, currency),
          ),
        ]),
      ]),
      element('ram:SpecifiedLineTradeDelivery', [
        element('ram:BilledQuantity', String(line.quantity ?? 1), {
          unitCode: UNIT,
        }),
      ]),
      element('ram:SpecifiedLineTradeSettlement', [
        element('ram:ApplicableTradeTax', [
          element('ram:TypeCode', 'VAT'),
          element('ram:CategoryCode', vatCategory(snapshot).code),
          element('ram:RateApplicablePercent', percent(line.vatRate ?? 0)),
        ]),
        line.discountAmount > 0
          ? element('ram:SpecifiedTradeAllowanceCharge', [
              element('ram:ChargeIndicator', [
                element('udt:Indicator', 'false'),
              ]),
              element(
                'ram:ActualAmount',
                decimal(line.discountAmount, currency),
              ),
              element('ram:ReasonCode', DISCOUNT),
            ])
          : null,
        element('ram:SpecifiedTradeSettlementLineMonetarySummation', [
          element('ram:LineTotalAmount', decimal(line.amount, currency)),
        ]),
      ]),
    ]),
  );
}

function seller(
  { seller, vatRegime }: DocumentSnapshot,
  address: ElectronicAddress,
): string | null {
  return element('ram:SellerTradeParty', [
    element('ram:Name', seller.name),
    ...identity(seller),
    seller.email &&
      element('ram:DefinedTradeContact', [
        element('ram:PersonName', seller.name),
        seller.phone &&
          element('ram:TelephoneUniversalCommunication', [
            element('ram:CompleteNumber', seller.phone),
          ]),
        element('ram:EmailURIUniversalCommunication', [
          element('ram:URIID', seller.email),
        ]),
      ]),
    postalAddress(seller),
    electronicAddress(address),
    taxNumber(seller.vatNumber, 'VA'),
    // A company without a VAT number repeats its SIREN: rule BR-FR-CO-16.
    vatRegime === VatRegime.EXEMPT && !seller.vatNumber
      ? taxNumber(seller.siren, 'FC')
      : null,
  ]);
}

function buyer(
  { buyer }: DocumentSnapshot,
  address: ElectronicAddress,
): string | null {
  return element('ram:BuyerTradeParty', [
    element('ram:Name', buyer.name),
    ...identity(buyer),
    postalAddress(buyer),
    electronicAddress(address),
    taxNumber(buyer.vatNumber, 'VA'),
  ]);
}

function identity({ siren }: Party): (string | null)[] {
  return [
    siren &&
      element('ram:SpecifiedLegalOrganization', [
        element('ram:ID', siren, { schemeID: SIREN_SCHEME }),
      ]),
  ];
}

function taxNumber(value: string | null, schemeID: string): string | null {
  return (
    value &&
    element('ram:SpecifiedTaxRegistration', [
      element('ram:ID', value, { schemeID }),
    ])
  );
}

function postalAddress(party: Party): string | null {
  return element('ram:PostalTradeAddress', [
    element('ram:PostcodeCode', party.postalCode),
    element('ram:LineOne', party.addressLine1),
    element('ram:LineTwo', party.addressLine2),
    element('ram:CityName', party.city),
    element('ram:CountryID', party.country),
  ]);
}

function electronicAddress({
  scheme,
  value,
}: ElectronicAddress): string | null {
  return element('ram:URIUniversalCommunication', [
    element('ram:URIID', value, { schemeID: scheme }),
  ]);
}

/** Where goods go, which a sale to another country of the EU has to say. */
function delivery({ snapshot }: PrintedDocument): string | null {
  return vatCategory(snapshot).code === 'K'
    ? element('ram:ApplicableHeaderTradeDelivery', [
        element('ram:ShipToTradeParty', [postalAddress(snapshot.buyer)]),
      ])
    : null;
}

/** Code 30: a credit transfer, to the account printed on the invoice. */
function paymentMeans({ bankAccount }: DocumentSnapshot): string | null {
  return bankAccount
    ? element('ram:SpecifiedTradeSettlementPaymentMeans', [
        element('ram:TypeCode', '30'),
        element('ram:PayeePartyCreditorFinancialAccount', [
          element('ram:IBANID', bankAccount.iban),
        ]),
        element('ram:PayeeSpecifiedCreditorFinancialInstitution', [
          element('ram:BICID', bankAccount.bic),
        ]),
      ])
    : null;
}

function settlement(document: PrintedDocument): string | null {
  const { currency, snapshot, totals } = document;
  const { code, reason, reasonCode } = vatCategory(snapshot);
  const dueDateType = vatDueDateType(snapshot);
  const total = decimal(totals.amount, currency);

  return element('ram:ApplicableHeaderTradeSettlement', [
    element('ram:InvoiceCurrencyCode', currency),
    document.kind === 'invoice' ? paymentMeans(snapshot) : null,
    ...totals.groups.map(({ vatRate, amount, tax }) =>
      element('ram:ApplicableTradeTax', [
        element('ram:CalculatedAmount', decimal(tax, currency)),
        element('ram:TypeCode', 'VAT'),
        element('ram:ExemptionReason', reason ?? null),
        element('ram:BasisAmount', decimal(amount, currency)),
        element('ram:CategoryCode', code),
        element('ram:ExemptionReasonCode', reasonCode ?? null),
        element('ram:DueDateTypeCode', dueDateType),
        element('ram:RateApplicablePercent', percent(vatRate)),
      ]),
    ),
    element('ram:BillingSpecifiedPeriod', [
      element('ram:StartDateTime', [dateTime(document.periodStart)]),
      element('ram:EndDateTime', [dateTime(document.periodLastDay)]),
    ]),
    element('ram:SpecifiedTradePaymentTerms', [
      element(
        'ram:Description',
        document.kind === 'invoice'
          ? (snapshot.look?.paymentTerms ?? null)
          : `${LABELS[snapshot.locale].correctedInvoice} ${document.invoiceNumber}`,
      ),
      document.kind === 'invoice'
        ? element('ram:DueDateDateTime', [dateTime(document.dueAt)])
        : null,
    ]),
    element('ram:SpecifiedTradeSettlementHeaderMonetarySummation', [
      element(
        'ram:LineTotalAmount',
        decimal(totals.amountExclTax ?? 0, currency),
      ),
      element(
        'ram:TaxBasisTotalAmount',
        decimal(totals.amountExclTax ?? 0, currency),
      ),
      element('ram:TaxTotalAmount', decimal(totals.amountTax ?? 0, currency), {
        currencyID: currency,
      }),
      element('ram:GrandTotalAmount', total),
      element('ram:DuePayableAmount', total),
    ]),
    document.kind === 'creditNote'
      ? element('ram:InvoiceReferencedDocument', [
          element('ram:IssuerAssignedID', document.invoiceNumber),
          element('ram:FormattedIssueDateTime', [
            dateTime(document.invoiceIssuedAt, 'qdt'),
          ]),
        ])
      : null,
  ]);
}

function vatCategory(snapshot: DocumentSnapshot): VatCategory {
  const labels = LABELS[snapshot.locale];

  if (snapshot.vatRegime === VatRegime.EXEMPT) {
    return {
      code: 'E',
      reason: labels.exempt,
      reasonCode: 'VATEX-FR-FRANCHISE',
    };
  }

  switch (snapshot.vatTreatment) {
    case VatTreatment.DOMESTIC:
      return { code: 'S' };
    case VatTreatment.OUTSIDE_EU:
      return {
        code: 'G',
        reason: labels.outsideEu,
        reasonCode: 'VATEX-EU-G',
      };
    case VatTreatment.REVERSE_CHARGE:
      return snapshot.operationCategory === OperationCategory.GOODS
        ? {
            code: 'K',
            reason: labels.reverseCharge,
            reasonCode: 'VATEX-EU-IC',
          }
        : {
            code: 'AE',
            reason: labels.reverseCharge,
            reasonCode: 'VATEX-EU-AE',
          };
  }
}

/** 72: when it is paid. 5: when it is issued. */
function vatDueDateType(snapshot: DocumentSnapshot): string | null {
  if (isVatDueOnPayment(snapshot)) {
    return '72';
  }

  return vatCategory(snapshot).code === 'S' && snapshot.isVatOnDebits
    ? '5'
    : null;
}

function dateTime(date: Date, namespace = 'udt'): string | null {
  return element(
    `${namespace}:DateTimeString`,
    date.toISOString().slice(0, 10).replace(/-/g, ''),
    { format: '102' },
  );
}

/** Exact: from an integer of minor units, never through a float. */
export function decimal(amount: number, currency: string): string {
  const digits = minorUnitDigits(currency);
  const text = String(Math.abs(amount)).padStart(digits + 1, '0');
  const split = text.length - digits;
  const sign = amount < 0 ? '-' : '';

  return digits === 0
    ? `${sign}${text}`
    : `${sign}${text.slice(0, split)}.${text.slice(split)}`;
}

export function percent(basisPoints: number): string {
  return decimal(basisPoints, 'EUR');
}
