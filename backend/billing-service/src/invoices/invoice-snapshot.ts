import {
  Customer,
  OperationCategory,
  Prisma,
  TenantSettings,
  VatRegime,
  VatTreatment,
} from '@prisma/client';
import {
  DEFAULT_VAT_RATE,
  PLACEHOLDER_BILLING_EMAIL,
} from '../tenant-settings/default-settings';
import {
  type DocumentLook,
  documentLookOf,
} from '../tenant-settings/document-look';
import { toCountryCode } from '../common/validation/legal-identity.decorator';
import { Locale, toLocale } from '../email/email-template';
import { TaxContext } from './invoice-tax';

export type Party = {
  name: string;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  siren: string | null;
  vatNumber: string | null;
};

export type BankAccount = { iban: string; bic: string | null };

/**
 * What an issued document says about the seller, the buyer and the law that
 * day. It is stored with the document, and never read again from the settings.
 */
export type DocumentSnapshot = {
  locale: Locale;
  seller: Party & {
    legalForm: string | null;
    shareCapital: string | null;
    registerCity: string | null;
    taxId: string | null;
  };
  buyer: Party;
  vatRegime: VatRegime | null;
  vatTreatment: VatTreatment;
  isVatOnDebits: boolean;
  operationCategory: OperationCategory;
  latePaymentTerms: string | null;
  footer: string | null;
  /** Absent from the documents older than the bank details. */
  bankAccount?: BankAccount | null;
  /** Written for this invoice only: payment terms, number of an order... */
  terms?: string | null;
  /** Absent from the documents older than the logo and the colors. */
  look?: DocumentLook;
};

export type DocumentContext = { snapshot: DocumentSnapshot; tax: TaxContext };

export async function getDocumentContext(
  client: Prisma.TransactionClient,
  tenantId: number,
  customerId: number,
): Promise<DocumentContext> {
  const [settings, tenant, customer] = [
    await client.tenantSettings.findUnique({ where: { tenantId } }),
    await client.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
    await client.customer.findFirstOrThrow({
      where: { id: customerId, tenantId },
    }),
  ];

  return {
    snapshot: snapshotOf(settings, tenant.name, customer),
    tax: taxContextOf(settings, customer),
  };
}

type Buyer = Omit<Party, 'phone'> & Pick<Customer, 'locale' | 'vatTreatment'>;

export function snapshotOf(
  settings: TenantSettings | null,
  tenantName: string,
  customer: Buyer,
): DocumentSnapshot {
  return {
    locale: toLocale(customer.locale),
    seller: sellerOf(settings, tenantName),
    buyer: buyerOf(customer),
    vatRegime: settings?.vatRegime ?? null,
    vatTreatment: customer.vatTreatment,
    isVatOnDebits: settings?.isVatOnDebits ?? false,
    operationCategory:
      settings?.operationCategory ?? OperationCategory.SERVICES,
    latePaymentTerms: settings?.latePaymentTerms || null,
    footer: settings?.invoiceFooter || null,
    bankAccount: settings?.iban
      ? { iban: settings.iban, bic: settings.bic }
      : null,
    look: documentLookOf(settings),
  };
}

export function taxContextOf(
  settings: Pick<TenantSettings, 'vatRegime' | 'vatRate'> | null,
  customer: Pick<Customer, 'vatTreatment'>,
): TaxContext {
  return {
    vatRegime: settings?.vatRegime ?? null,
    vatRate: settings?.vatRate ?? DEFAULT_VAT_RATE,
    vatTreatment: customer.vatTreatment,
  };
}

export function sellerOf(
  settings: TenantSettings | null,
  tenantName: string,
): DocumentSnapshot['seller'] {
  const email = settings?.billingEmail;

  return {
    name: settings?.companyName ?? tenantName,
    email: email && email !== PLACEHOLDER_BILLING_EMAIL ? email : null,
    phone: settings?.phone || null,
    addressLine1: settings?.addressLine1 || null,
    addressLine2: settings?.addressLine2 || null,
    postalCode: settings?.postalCode || null,
    city: settings?.city || null,
    // Older settings can hold a name, which no electronic invoice accepts.
    country: settings?.country
      ? (toCountryCode(settings.country) ?? settings.country)
      : null,
    siren: settings?.siren ?? null,
    vatNumber: settings?.vatNumber || null,
    legalForm: settings?.legalForm || null,
    shareCapital: settings?.shareCapital || null,
    registerCity: settings?.registerCity || null,
    taxId: settings?.taxId || null,
  };
}

export function buyerOf(customer: Omit<Party, 'phone'>): Party {
  return {
    name: customer.name,
    email: customer.email,
    phone: null,
    addressLine1: customer.addressLine1,
    addressLine2: customer.addressLine2,
    postalCode: customer.postalCode,
    city: customer.city,
    country: customer.country,
    siren: customer.siren,
    vatNumber: customer.vatNumber,
  };
}

/** The company as it would be on an invoice issued now. */
export async function getSellerContext(
  client: Prisma.TransactionClient,
  tenantId: number,
): Promise<Pick<DocumentSnapshot, 'seller' | 'vatRegime'>> {
  const { settings, name } = await client.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { name: true, settings: true },
  });

  return {
    seller: sellerOf(settings, name),
    vatRegime: settings?.vatRegime ?? null,
  };
}
