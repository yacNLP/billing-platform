import { Prisma, Subscription } from '@prisma/client';
import { taxContextOf } from '../invoices/invoice-snapshot';
import { totalsOf, vatRateOf } from '../invoices/invoice-tax';

type Billed = Pick<Subscription, 'customerId' | 'amountSnapshot'>;

/** Tells what one period of a subscription is billed, VAT included. */
export async function getInvoiceTotals(
  client: Prisma.TransactionClient,
  tenantId: number,
  subscriptions: Billed[],
): Promise<(subscription: Billed) => number> {
  const settings = await client.tenantSettings.findUnique({
    where: { tenantId },
    select: { vatRegime: true, vatRate: true },
  });

  // Nothing depends on the customer then.
  if (settings?.vatRegime !== 'STANDARD') {
    return ({ amountSnapshot }) => amountSnapshot;
  }

  const customers = await client.customer.findMany({
    where: {
      tenantId,
      // The few that differ, instead of every customer of a long list.
      vatTreatment: { not: 'DOMESTIC' },
      ...(subscriptions.length === 1
        ? { id: subscriptions[0].customerId }
        : {}),
    },
    select: { id: true, vatTreatment: true },
  });
  const treatments = new Map(
    customers.map(({ id, vatTreatment }) => [id, vatTreatment]),
  );

  return ({ customerId, amountSnapshot }) => {
    const vatRate = vatRateOf(
      taxContextOf(settings, {
        vatTreatment: treatments.get(customerId) ?? 'DOMESTIC',
      }),
    );

    return totalsOf([{ amount: amountSnapshot, vatRate }]).amount;
  };
}
