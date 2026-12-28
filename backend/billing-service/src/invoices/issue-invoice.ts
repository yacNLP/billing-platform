import { Invoice, InvoiceStatus, Prisma } from '@prisma/client';
import { lockTenant } from '../common/tenant/lock-tenant';
import { getDocumentContext } from './invoice-snapshot';
import { assertComplete } from './invoice-requirements';
import { type TaxContext, totalsOf, vatRateOf } from './invoice-tax';
import { nextInvoiceNumber } from './invoice-number';
import { startOfDay } from '../subscriptions/billing-period';

export type InvoiceLineInput = {
  description: string;
  quantity: number;
  /** Without VAT, in minor units. */
  unitAmount: number;
  /** Taken off the line, without VAT. */
  discountAmount?: number;
  /** In basis points. The usual rate of the company when absent. */
  vatRate?: number;
};

export type InvoiceInput = {
  tenantId: number;
  customerId: number;
  /** Null for a one-off invoice. */
  subscriptionId: number | null;
  /** When it completes the invoice of the period after a change. */
  subscriptionChangeId?: number;
  currency: string;
  periodStart: Date;
  periodEnd: Date;
  issuedAt: Date;
  dueAt: Date;
  lines: InvoiceLineInput[];
  /** Printed on this invoice only. */
  terms?: string | null;
};

/**
 * The only way to issue an invoice: refuses it when a legal mention is missing,
 * gives its number, computes its VAT and keeps a copy of what it mentions.
 */
export async function issueInvoice(
  tx: Prisma.TransactionClient,
  { lines: inputs, terms, ...data }: InvoiceInput,
): Promise<Invoice> {
  // The settings that it reads stay those of the company until it is issued.
  await lockTenant(tx, data.tenantId);
  const context = await getDocumentContext(tx, data.tenantId, data.customerId);
  const snapshot = { ...context.snapshot, ...(terms ? { terms } : {}) };
  assertComplete(snapshot, { id: data.customerId, name: snapshot.buyer.name });
  const invoiceNumber = await nextInvoiceNumber(
    tx,
    data.tenantId,
    data.issuedAt,
  );
  const lines = priceLines(context.tax, inputs).map((line, index) => ({
    ...line,
    tenantId: data.tenantId,
    position: index + 1,
  }));
  const totals = totalsOf(lines);

  return tx.invoice.create({
    data: {
      ...data,
      invoiceNumber,
      status: InvoiceStatus.ISSUED,
      amountDue: totals.amount,
      amountExclTax: totals.amountExclTax,
      amountTax: totals.amountTax,
      amountPaid: 0,
      snapshot,
      lines: { create: lines },
    },
  });
}

/** The amount and the VAT of each line, as an invoice stores them. */
export function priceLines(tax: TaxContext, lines: InvoiceLineInput[]) {
  return lines.map(
    ({ description, quantity, unitAmount, discountAmount = 0, vatRate }) => ({
      description,
      quantity,
      unitAmount,
      discountAmount,
      amount: quantity * unitAmount - discountAmount,
      vatRate: vatRateOf(tax, vatRate),
    }),
  );
}

/**
 * The end of a period is the first moment of the next one, and its day belongs
 * to the next one, even when an older period ends in the middle of it.
 */
export function lastDayOf(period: { periodStart: Date; periodEnd: Date }) {
  const end = startOfDay(period.periodEnd).getTime() - 1;
  return new Date(Math.max(end, period.periodStart.getTime()));
}

/** What a subscription bills for a period, in the language of the customer. */
export function subscriptionLineText(
  planName: string,
  period: { periodStart: Date; periodEnd: Date },
  locale: string,
): string {
  return `${planName}, ${periodText(period, locale)}`;
}

/** The first and the last day of a period, in the language of the customer. */
export function periodText(
  period: { periodStart: Date; periodEnd: Date },
  locale: string,
): string {
  const format = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'fr-FR', {
    dateStyle: 'short',
    timeZone: 'UTC',
  });
  const [from, to] = [period.periodStart, lastDayOf(period)].map((date) =>
    format.format(date),
  );

  return locale === 'en' ? `from ${from} to ${to}` : `du ${from} au ${to}`;
}
