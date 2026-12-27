import { Prisma } from '@prisma/client';
import { taxContextOf } from '../invoices/invoice-snapshot';
import {
  type InvoiceTotals,
  totalsOf,
  vatRateOf,
} from '../invoices/invoice-tax';

type Buyer = { customerId: number };

/** The totals of an amount without VAT, once billed to a customer. */
export type GetTotals = (buyer: Buyer, amount: number) => InvoiceTotals;

/** Tells what the customers are billed, VAT included. */
export async function getInvoiceTotals(
  client: Prisma.TransactionClient,
  tenantId: number,
  buyers: Buyer[],
): Promise<GetTotals> {
  const settings = await client.tenantSettings.findUnique({
    where: { tenantId },
    select: { vatRegime: true, vatRate: true },
  });

  if (!settings?.vatRegime) {
    return (_, amount) => totalsOf([{ amount, vatRate: null }]);
  }

  const customers = await client.customer.findMany({
    where: {
      tenantId,
      // The few that differ, instead of every customer of a long list.
      vatTreatment: { not: 'DOMESTIC' },
      ...(buyers.length === 1 ? { id: buyers[0].customerId } : {}),
    },
    select: { id: true, vatTreatment: true },
  });
  const treatments = new Map(
    customers.map(({ id, vatTreatment }) => [id, vatTreatment]),
  );

  return ({ customerId }, amount) => {
    const vatRate = vatRateOf(
      taxContextOf(settings, {
        vatTreatment: treatments.get(customerId) ?? 'DOMESTIC',
      }),
    );

    return totalsOf([{ amount, vatRate }]);
  };
}
