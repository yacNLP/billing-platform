import { UnprocessableEntityException } from '@nestjs/common';
import { Prisma, VatRegime, VatTreatment } from '@prisma/client';
import {
  isSiren,
  isVatNumber,
  toCountryCode,
} from '../common/validation/legal-identity.decorator';
import {
  buyerOf,
  type DocumentSnapshot,
  sellerOf,
  type Party,
} from './invoice-snapshot';

/** What an invoice lacks before it can be issued, by the page that completes it. */
export type MissingDetails = { seller: string[]; customer: string[] };

type Parties = Pick<
  DocumentSnapshot,
  'seller' | 'buyer' | 'vatRegime' | 'vatTreatment'
>;

/** The forms of company that must tell their share capital. */
const WITH_SHARE_CAPITAL =
  /^(SOCIETE|SARL|EURL|SAS|SASU|SA|SCA|SCS|SNC|SCOP|SELARL|SELARLU|SELAS|SELASU|SELAFA|SCI|SCP|SCM)\b/;

/** An invoice that lacks a legal mention is refused before it takes a number. */
export class IncompleteInvoiceException extends UnprocessableEntityException {
  constructor(missing: MissingDetails, customer: { id: number; name: string }) {
    super({
      statusCode: 422,
      error: 'Incomplete invoice',
      message: describeMissing(missing, customer.name),
      missing,
      customerId: customer.id,
    });
  }
}

export function assertComplete(
  parties: Parties,
  customer: { id: number; name: string },
): void {
  const missing = missingDetails(parties);

  if (!isComplete(missing)) {
    throw new IncompleteInvoiceException(missing, customer);
  }
}

export function isComplete({ seller, customer }: MissingDetails): boolean {
  return seller.length + customer.length === 0;
}

/** One sentence for each page to open. */
export function describeMissing(
  { seller, customer }: MissingDetails,
  customerName: string,
): string[] {
  return [
    ...(seller.length > 0
      ? [
          `No invoice can be issued before the settings are complete: ${seller.join(', ')}`,
        ]
      : []),
    ...(customer.length > 0
      ? [
          `No invoice can be issued before the customer ${customerName} is complete: ${customer.join(', ')}`,
        ]
      : []),
  ];
}

/**
 * The mentions of article 242 nonies A of annex II of the CGI and of article
 * L441-9 of the code de commerce that depend on what the company typed. The
 * others are always printed. See docs/invoicing.md for the sources, and for
 * what is not checked.
 */
export function missingDetails(parties: Parties): MissingDetails {
  return {
    seller: missingFromSeller(parties),
    customer: missingFromCustomer(parties),
  };
}

export function missingFromSeller({
  seller,
  vatRegime,
}: Pick<Parties, 'seller' | 'vatRegime'>): string[] {
  return labelsOf({
    'company name': seller.name.trim(),
    'legal form': seller.legalForm?.trim(),
    'share capital':
      !needsShareCapital(seller.legalForm) || seller.shareCapital?.trim(),
    SIREN: seller.siren && isSiren(seller.siren),
    ...addressOf(seller),
    'VAT regime': vatRegime,
    'VAT number':
      vatRegime !== VatRegime.STANDARD ||
      isVatNumber((seller.vatNumber ?? '').replace(/[\s.-]/g, '')),
  });
}

export function missingFromCustomer({
  buyer,
  vatTreatment,
}: Pick<Parties, 'buyer' | 'vatTreatment'>): string[] {
  return labelsOf({
    name: buyer.name.trim(),
    ...addressOf(buyer),
    // The customer pays the VAT: their number tells the tax office who.
    'VAT number':
      vatTreatment !== VatTreatment.REVERSE_CHARGE || buyer.vatNumber,
  });
}

/** What each customer lacks, and the company, without reading them one by one. */
export async function findMissingDetails(
  client: Prisma.TransactionClient,
  tenantId: number,
  customerIds: number[],
): Promise<(customerId: number) => { name: string; missing: MissingDetails }> {
  const { settings, name } = await client.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { name: true, settings: true },
  });
  const customers = await client.customer.findMany({
    where: { tenantId, id: { in: [...new Set(customerIds)] } },
  });
  const seller = missingFromSeller({
    seller: sellerOf(settings, name),
    vatRegime: settings?.vatRegime ?? null,
  });
  const byId = new Map(
    customers.map((customer) => [
      customer.id,
      {
        name: customer.name,
        missing: {
          seller,
          customer: missingFromCustomer({
            buyer: buyerOf(customer),
            vatTreatment: customer.vatTreatment,
          }),
        },
      },
    ]),
  );

  return (customerId) =>
    byId.get(customerId) ?? { name: '', missing: { seller, customer: [] } };
}

function addressOf(party: Party) {
  const country = toCountryCode(party.country ?? '');

  return {
    address: party.addressLine1?.trim(),
    // Some countries have none.
    'postal code': (country && country !== 'FR') || party.postalCode?.trim(),
    city: party.city?.trim(),
    country,
  };
}

function labelsOf(details: Record<string, unknown>): string[] {
  return Object.entries(details)
    .filter(([, isThere]) => !isThere)
    .map(([label]) => label);
}

function needsShareCapital(legalForm: string | null): boolean {
  return WITH_SHARE_CAPITAL.test(
    (legalForm ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f.]/g, '')
      .trim()
      .toUpperCase(),
  );
}
