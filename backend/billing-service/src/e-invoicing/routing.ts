import type { Customer, EInvoicingAccount } from '@prisma/client';
import type { DocumentSnapshot } from '../invoices/invoice-snapshot';
import type { ElectronicAddress, Routing } from './cii';

/** The scheme of the French directory. */
const FRENCH = '0225';
const EMAIL = 'EM';

/**
 * Where a document goes, today and not on the day of its issue: a company may
 * change platform or address in between.
 *
 * Null when an address does not belong to the company named on the document.
 */
export function routingOf(
  { seller, buyer }: DocumentSnapshot,
  account: Pick<EInvoicingAccount, 'electronicAddress'> | null,
  customer: Pick<Customer, 'electronicAddress'>,
): Routing | null {
  const from = frenchAddress(seller.siren, account?.electronicAddress);
  const to = buyer.siren
    ? frenchAddress(buyer.siren, customer.electronicAddress)
    : // Not in the directory: the platform only declares the sale.
      { scheme: EMAIL, value: buyer.email ?? '' };

  return from && to?.value ? { seller: from, buyer: to } : null;
}

function frenchAddress(
  siren: string | null,
  chosen: string | null | undefined,
): ElectronicAddress | null {
  const value = chosen ?? siren;

  return siren && value?.startsWith(siren) ? { scheme: FRENCH, value } : null;
}
