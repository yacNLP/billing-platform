import { InvoiceStatus, Prisma } from '@prisma/client';
import { remainingAmount } from '../invoices/invoice-settlement';

export type OutstandingDebt = {
  currency: string;
  amount: number;
  /** The part of the amount whose due date has passed. */
  overdueAmount: number;
  invoices: number;
};

/** What is still due on the invoices of a subscription, by currency. */
export async function getOutstandingDebts(
  client: Prisma.TransactionClient,
  tenantId: number,
  subscriptionId: number,
): Promise<OutstandingDebt[]> {
  const now = new Date();
  const invoices = await client.invoice.findMany({
    where: {
      tenantId,
      subscriptionId,
      status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.OVERDUE] },
    },
    select: {
      status: true,
      currency: true,
      amountDue: true,
      amountPaid: true,
      amountCredited: true,
      dueAt: true,
    },
    orderBy: { id: 'asc' },
  });
  const debts = new Map<string, OutstandingDebt>();

  for (const invoice of invoices) {
    const remaining = remainingAmount(invoice);

    if (remaining <= 0) {
      continue;
    }

    const debt = debts.get(invoice.currency) ?? {
      currency: invoice.currency,
      amount: 0,
      overdueAmount: 0,
      invoices: 0,
    };
    const isOverdue =
      invoice.status === InvoiceStatus.OVERDUE || invoice.dueAt < now;

    debt.amount += remaining;
    debt.overdueAmount += isOverdue ? remaining : 0;
    debt.invoices += 1;
    debts.set(invoice.currency, debt);
  }

  return [...debts.values()];
}
