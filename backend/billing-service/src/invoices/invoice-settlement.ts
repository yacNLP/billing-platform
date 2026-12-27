import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Invoice, InvoiceStatus, Prisma } from '@prisma/client';
import { lockTenant } from '../common/tenant/lock-tenant';

type Balance = Pick<Invoice, 'amountDue' | 'amountPaid' | 'amountCredited'>;

/** What the customer still owes. Negative when money must be given back. */
export function remainingAmount(invoice: Balance): number {
  return invoice.amountDue - invoice.amountCredited - invoice.amountPaid;
}

/** Reads an invoice that nothing else can change until the transaction ends. */
export async function lockInvoice(
  tx: Prisma.TransactionClient,
  tenantId: number,
  id: number,
): Promise<Invoice> {
  await lockTenant(tx, tenantId);
  await tx.$queryRaw`
    SELECT "id" FROM "Invoice"
    WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE`;
  const invoice = await tx.invoice.findFirst({ where: { id, tenantId } });

  if (!invoice) {
    throw new NotFoundException(`Invoice with id=${id} not found`);
  }

  return invoice;
}

/**
 * Refuses an operation that would not leave what its author expects. The same
 * request sent twice is refused this way, instead of being counted twice.
 */
export function assertRemainingAfter(
  invoice: Balance,
  change: { paid?: number; credited?: number },
  expected: number | undefined,
): void {
  const remaining =
    remainingAmount(invoice) - (change.paid ?? 0) - (change.credited ?? 0);

  if (remaining === (expected ?? 0)) {
    return;
  }

  if (expected === undefined) {
    throw new BadRequestException(
      `This would leave ${remaining} due on the invoice instead of 0. Send remainingAfter to confirm it`,
    );
  }

  throw new ConflictException(
    'The balance of the invoice changed. Reload it and try again.',
  );
}

/** Applies money or a credit to a locked invoice, and updates its status. */
export async function settleInvoice(
  tx: Prisma.TransactionClient,
  invoice: Invoice,
  change: { paid?: number; credited?: number },
  at: Date,
): Promise<Invoice> {
  const balance = {
    amountDue: invoice.amountDue,
    amountPaid: invoice.amountPaid + (change.paid ?? 0),
    amountCredited: invoice.amountCredited + (change.credited ?? 0),
  };

  if (balance.amountPaid < 0) {
    throw new ConflictException(
      'This money was already given back: cancel the refund first',
    );
  }

  const status = statusOf(invoice, balance);

  return tx.invoice.update({
    where: { id: invoice.id, tenantId: invoice.tenantId },
    data: {
      amountPaid: balance.amountPaid,
      amountCredited: balance.amountCredited,
      status,
      paidAt: status === InvoiceStatus.PAID ? (invoice.paidAt ?? at) : null,
      voidedAt: status === InvoiceStatus.VOID ? (invoice.voidedAt ?? at) : null,
    },
  });
}

function statusOf(invoice: Invoice, balance: Balance): InvoiceStatus {
  if (remainingAmount(balance) <= 0) {
    // Credited in full, and nothing is kept: the invoice asks for nothing.
    return balance.amountPaid === 0 ? InvoiceStatus.VOID : InvoiceStatus.PAID;
  }

  if (invoice.status === InvoiceStatus.OVERDUE) {
    return InvoiceStatus.OVERDUE;
  }

  if (invoice.status === InvoiceStatus.ISSUED) {
    return InvoiceStatus.ISSUED;
  }

  // Paid until now, and due again.
  return invoice.dueAt < new Date()
    ? InvoiceStatus.OVERDUE
    : InvoiceStatus.ISSUED;
}
