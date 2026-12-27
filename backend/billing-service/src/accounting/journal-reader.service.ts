import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { readInBatches } from '../common/read-in-batches';
import { CONFIRMED_REFUND } from '../payments/refund-states';
import type { AccountingSettingsView } from './accounting-settings';
import { type JournalEntry, JournalEntryFactory } from './journal-entries';

export type Journal = {
  /** By date, the sales of a day first. */
  entries: JournalEntry[];
  /** Left out: the books of a company are in one currency. */
  otherCurrencies: number;
  /** Online payments whose fee is not known yet: counted without it. */
  unknownFees: number;
  /** Marked as paid by an older version, so without the entry of the money. */
  paidWithoutPayment: number;
};

type Period = { gte: Date; lt: Date };

const BUYER = {
  customerId: true,
  customer: { select: { name: true } },
  snapshot: true,
} satisfies Prisma.InvoiceSelect;
const SOLD = {
  ...BUYER,
  id: true,
  invoiceNumber: true,
  issuedAt: true,
  voidedAt: true,
  updatedAt: true,
  amountDue: true,
  lines: {
    select: { amount: true, vatRate: true },
    orderBy: { position: 'asc' },
  },
} satisfies Prisma.InvoiceSelect;
const PAID_INVOICE = { select: { ...BUYER, invoiceNumber: true } };

/** Every entry of a period, from the documents and the money recorded. */
@Injectable()
export class JournalReader {
  async read(
    tx: Prisma.TransactionClient,
    tenantId: number,
    period: Period,
    currency: string,
    settings: AccountingSettingsView,
  ): Promise<Journal> {
    const factory = new JournalEntryFactory(settings);
    const where = { tenantId, currency };
    const entries: JournalEntry[] = [];
    let unknownFees = 0;

    for await (const invoice of readInBatches((id, take) =>
      tx.invoice.findMany({
        where: { ...where, issuedAt: period, id: { gt: id } },
        select: SOLD,
        orderBy: { id: 'asc' },
        take,
      }),
    )) {
      entries.push(factory.invoice(invoice));
    }

    for await (const invoice of readInBatches((id, take) =>
      tx.invoice.findMany({
        where: {
          ...where,
          status: 'VOID',
          creditNotes: { none: {} },
          voidedAt: period,
          id: { gt: id },
        },
        select: SOLD,
        orderBy: { id: 'asc' },
        take,
      }),
    )) {
      entries.push(
        factory.voidedInvoice(invoice, invoice.voidedAt ?? invoice.updatedAt),
      );
    }

    for await (const creditNote of readInBatches((id, take) =>
      tx.creditNote.findMany({
        where: { ...where, issuedAt: period, id: { gt: id } },
        include: {
          lines: { orderBy: { position: 'asc' } },
          invoice: {
            select: {
              ...BUYER,
              invoiceNumber: true,
              creditNotes: { select: { id: true, lines: true } },
            },
          },
        },
        orderBy: { id: 'asc' },
        take,
      }),
    )) {
      entries.push(
        factory.creditNote({
          ...creditNote,
          earlierLines: creditNote.invoice.creditNotes
            .filter(({ id }) => id < creditNote.id)
            .flatMap(({ lines }) => lines),
        }),
      );
    }

    for await (const payment of readInBatches((id, take) =>
      tx.payment.findMany({
        where: {
          ...where,
          status: 'SUCCESS',
          OR: [
            { paidAt: period },
            { paidAt: null, createdAt: period },
            { canceledAt: period },
          ],
          id: { gt: id },
        },
        include: {
          invoice: PAID_INVOICE,
          onlinePayment: { select: { feeAmount: true } },
        },
        orderBy: { id: 'asc' },
        take,
      }),
    )) {
      const { canceledAt, onlinePayment } = payment;
      const date = payment.paidAt ?? payment.createdAt;
      const isOnline = onlinePayment !== null;

      if (isWithin(date, period)) {
        entries.push(
          factory.payment({
            ...payment,
            date,
            isOnline,
            fee: onlinePayment?.feeAmount ?? 0,
          }),
        );
        unknownFees +=
          onlinePayment && onlinePayment.feeAmount === null ? 1 : 0;
      }

      if (canceledAt && isWithin(canceledAt, period)) {
        entries.push(
          factory.canceledPayment({ ...payment, isOnline }, canceledAt),
        );
      }
    }

    for await (const refund of readInBatches((id, take) =>
      tx.refund.findMany({
        where: {
          ...where,
          AND: [
            CONFIRMED_REFUND,
            { OR: [{ refundedAt: period }, { canceledAt: period }] },
          ],
          id: { gt: id },
        },
        include: { invoice: PAID_INVOICE },
        orderBy: { id: 'asc' },
        take,
      }),
    )) {
      const { canceledAt, refundedAt } = refund;
      const money = { ...refund, isOnline: refund.onlineStatus !== null };

      if (isWithin(refundedAt, period)) {
        entries.push(factory.refund(money, refundedAt));
      }

      if (canceledAt && isWithin(canceledAt, period)) {
        entries.push(factory.refund(money, canceledAt, true));
      }
    }

    const others = { tenantId, currency: { not: currency } };

    return {
      // Stable: the documents of a day stay in the order of their numbers.
      entries: entries.sort(
        (a, b) =>
          dayOf(a.date).localeCompare(dayOf(b.date)) ||
          b.journal.localeCompare(a.journal),
      ),
      otherCurrencies:
        (await tx.invoice.count({ where: { ...others, issuedAt: period } })) +
        (await tx.payment.count({
          where: { ...others, status: 'SUCCESS', paidAt: period },
        })),
      unknownFees,
      paidWithoutPayment: await tx.invoice.count({
        where: {
          ...where,
          status: 'PAID',
          paidAt: period,
          // A credit note alone can settle an invoice.
          amountPaid: { gt: 0 },
          payments: { none: { status: 'SUCCESS' } },
        },
      }),
    };
  }
}

function isWithin(date: Date, { gte, lt }: Period): boolean {
  return gte <= date && date < lt;
}

function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}
