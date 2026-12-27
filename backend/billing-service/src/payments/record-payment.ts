import { Invoice, Payment, PaymentStatus, Prisma } from '@prisma/client';
import { settleInvoice } from '../invoices/invoice-settlement';

type MoneyReceived = {
  amount: number;
  paidAt: Date;
  provider?: string;
  providerReference?: string;
};

/** Adds money received to a locked invoice. */
export async function recordPayment(
  tx: Prisma.TransactionClient,
  invoice: Invoice,
  received: MoneyReceived,
): Promise<{ payment: Payment; invoice: Invoice }> {
  const payment = await tx.payment.create({
    data: {
      ...received,
      tenantId: invoice.tenantId,
      invoiceId: invoice.id,
      status: PaymentStatus.SUCCESS,
      currency: invoice.currency,
    },
  });

  return {
    payment,
    invoice: await settleInvoice(
      tx,
      invoice,
      { paid: received.amount },
      received.paidAt,
    ),
  };
}
