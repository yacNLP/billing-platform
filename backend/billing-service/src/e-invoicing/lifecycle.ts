import { XMLParser } from 'fast-xml-parser';
import type { PrintedDocument } from '../invoices/document-pdf';
import { decimal, percent, Routing, typeCodeOf } from './cii';
import { COLLECTED } from './statuses';
import { element } from './xml';

export type Reason = {
  code: string | null;
  text: string | null;
  /** What the author of the status asks for. */
  action: string | null;
};

export type LifecycleMessage = {
  documentNumber: string;
  typeCode: string | null;
  sellerSiren: string | null;
  code: number;
  occurredAt: Date;
  reasons: Reason[];
};

const NAMESPACES = {
  'xmlns:rsm':
    'urn:un:unece:uncefact:data:standard:CrossDomainAcknowledgementAndResponse:100',
  'xmlns:ram':
    'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
  'xmlns:qdt': 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
  'xmlns:udt': 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
};
const MAX_REASONS = 20;
const MAX_TEXT = 500;

const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#',
  // "007" is not 7.
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (name) =>
    ['SpecifiedDocumentStatus', 'IncludedNote', 'GlobalID'].includes(name),
});

type Node = Record<string, unknown>;

/** Reads a status message (CDAR) of a platform. Throws when it is not one. */
export function parseLifecycle(xml: string): LifecycleMessage {
  // Such a message never defines entities: this one would be an attack.
  if (/<!(?:DOCTYPE|ENTITY)/i.test(xml)) {
    throw new Error('Unexpected document type');
  }

  const message = node(
    node(parser.parse(xml)).CrossDomainAcknowledgementAndResponse,
  );
  const acknowledgement = node(message.AcknowledgementDocument);
  const reference = node(acknowledgement.ReferenceReferencedDocument);
  const documentNumber = text(reference.IssuerAssignedID);
  const code = Number(text(reference.ProcessConditionCode));
  const occurredAt = parisTime(
    text(node(acknowledgement.IssueDateTime).DateTimeString),
  );

  if (!documentNumber || !Number.isInteger(code) || code <= 0 || !occurredAt) {
    throw new Error('Not a status message');
  }

  return {
    documentNumber,
    typeCode: text(reference.TypeCode),
    sellerSiren:
      list(node(reference.IssuerTradeParty).GlobalID)
        .filter((id) => node(id)['@schemeID'] === '0002')
        .map(text)[0] ?? null,
    code,
    occurredAt,
    reasons: list(reference.SpecifiedDocumentStatus)
      .slice(0, MAX_REASONS)
      .map((status) => toReason(node(status)))
      .filter(({ code, text, action }) => code || text || action),
  };
}

function toReason(status: Node): Reason {
  const notes = list(status.IncludedNote)
    .map((note) => text(node(note).Content))
    .filter(Boolean);

  return {
    code: text(status.ReasonCode),
    text:
      [text(status.Reason), ...notes]
        .filter(Boolean)
        .join(' — ')
        .slice(0, MAX_TEXT) || null,
    action: text(status.RequestedAction),
  };
}

export type CollectedAmount = { vatRate: number; amount: number };

/**
 * Tells the platform what a customer paid, VAT included, by rate. Negative when
 * the money was given back. The tax office computes the VAT due from it.
 */
export function renderCollected(
  document: PrintedDocument,
  routing: Routing,
  {
    amounts,
    collectedAt,
    depositedAt,
    now,
  }: {
    amounts: CollectedAmount[];
    collectedAt: Date;
    depositedAt: Date;
    now: Date;
  },
): string {
  const { snapshot, currency } = document;
  const typeCode = typeCodeOf(document);
  const issuedOn = day(document.issuedAt);
  const root = element(
    'rsm:CrossDomainAcknowledgementAndResponse',
    [
      element('rsm:ExchangedDocumentContext', [
        element('ram:BusinessProcessSpecifiedDocumentContextParameter', [
          element('ram:ID', 'REGULATED'),
        ]),
        element('ram:GuidelineSpecifiedDocumentContextParameter', [
          element('ram:ID', 'urn.cpro.gouv.fr:1p0:CDV:invoice'),
        ]),
      ]),
      element('rsm:ExchangedDocument', [
        element(
          'ram:ID',
          `${document.number}_${COLLECTED}_${time(now)}#${typeCode}_${issuedOn}`,
        ),
        element('ram:IssueDateTime', [dateTime(time(now), '204')]),
        element('ram:SenderTradeParty', [element('ram:RoleCode', 'WK')]),
        party('ram:IssuerTradeParty', snapshot.seller, 'SE'),
        party('ram:RecipientTradeParty', snapshot.buyer, 'BY', routing.buyer),
        element('ram:RecipientTradeParty', [
          element('ram:GlobalID', '0000', { schemeID: '0238' }),
          element('ram:Name', 'PPF'),
          element('ram:RoleCode', 'DFH'),
        ]),
      ]),
      element('rsm:AcknowledgementDocument', [
        element('ram:MultipleReferencesIndicator', [
          element('udt:Indicator', 'false'),
        ]),
        element('ram:TypeCode', '23'),
        element('ram:IssueDateTime', [dateTime(time(now), '204')]),
        element('ram:ReferenceReferencedDocument', [
          element('ram:IssuerAssignedID', document.number),
          element('ram:StatusCode', '47'),
          element('ram:TypeCode', typeCode),
          element('ram:ReceiptDateTime', [dateTime(time(depositedAt), '204')]),
          element('ram:FormattedIssueDateTime', [
            dateTime(issuedOn, '102', 'qdt'),
          ]),
          element('ram:ProcessConditionCode', String(COLLECTED)),
          element('ram:ProcessCondition', 'Encaissée'),
          element('ram:IssuerTradeParty', [
            element('ram:GlobalID', snapshot.seller.siren, {
              schemeID: '0002',
            }),
          ]),
          element('ram:SpecifiedDocumentStatus', [
            element('ram:SequenceNumeric', '1'),
            ...amounts.map(({ vatRate, amount }) =>
              element('ram:SpecifiedDocumentCharacteristic', [
                element('ram:TypeCode', 'MEN'),
                element('ram:ValueChangedIndicator', [
                  element('udt:IndicatorString', 'false'),
                ]),
                element('ram:ValueAmount', decimal(amount, currency), {
                  currencyID: currency,
                }),
                element('ram:ValueDateTime', [
                  dateTime(day(collectedAt), '102'),
                ]),
                element('ram:ValuePercent', percent(vatRate)),
              ]),
            ),
          ]),
        ]),
      ]),
    ],
    NAMESPACES,
  );

  return `<?xml version="1.0" encoding="UTF-8"?>\n${root}`;
}

function party(
  name: string,
  { siren, name: label }: { siren: string | null; name: string },
  role: string,
  address?: { scheme: string; value: string },
): string | null {
  return element(name, [
    element('ram:GlobalID', siren, { schemeID: '0002' }),
    element('ram:Name', label),
    element('ram:RoleCode', role),
    address
      ? element('ram:URIUniversalCommunication', [
          element('ram:URIID', address.value, { schemeID: address.scheme }),
        ])
      : null,
  ]);
}

function dateTime(value: string, format: string, prefix = 'udt') {
  return element(`${prefix}:DateTimeString`, value, { format });
}

/** The same day as on the document, which is in UTC. */
function day(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, '');
}

/** The messages are in the time of Paris: rule BR-FR-CDV-18. */
function time(date: Date): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Paris',
    dateStyle: 'short',
    timeStyle: 'medium',
  })
    .format(date)
    .replace(/\D/g, '');
}

function parisTime(value: string | null): Date | null {
  const parts = /^(\d{4})(\d\d)(\d\d)(?:(\d\d)(\d\d)(\d\d)?)?$/.exec(
    value ?? '',
  );

  if (!parts) {
    return null;
  }

  const [, year, month, date, hours = '00', minutes = '00', seconds = '00'] =
    parts;
  const asUtc = new Date(
    `${year}-${month}-${date}T${hours}:${minutes}:${seconds}Z`,
  );

  if (Number.isNaN(asUtc.getTime())) {
    return null;
  }

  const wanted = `${year}${month}${date}${hours}${minutes}${seconds}`;

  // One or two hours before, depending on the season.
  return (
    [2, 1]
      .map((offset) => new Date(asUtc.getTime() - offset * 3_600_000))
      .find((candidate) => time(candidate) === wanted) ?? asUtc
  );
}

function node(value: unknown): Node {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Node)
    : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined ? [] : [value];
}

function text(value: unknown): string | null {
  const content = typeof value === 'object' ? node(value)['#'] : value;

  return typeof content === 'string' && content.trim()
    ? content.trim().slice(0, MAX_TEXT)
    : null;
}
