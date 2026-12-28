import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrintedDocument, PrintedLogo } from './document-pdf';
import { SAMPLE_PREFIX } from '../numbering/number-format';
import { DocumentSnapshot, getDocumentContext } from './invoice-snapshot';
import { creditTotals, totalsOf } from './invoice-tax';
import { lastDayOf, subscriptionLineText } from './issue-invoice';

type Client = Prisma.TransactionClient;

export type IssuedDocument = {
  document: PrintedDocument;
  /** False for an old invoice, which follows the current settings. */
  isFrozen: boolean;
};

/** An issued invoice, as its PDF and its electronic version show it. */
export async function readInvoice(
  client: Client,
  tenantId: number,
  id: number,
): Promise<IssuedDocument> {
  const invoice = await client.invoice.findFirst({
    where: { id, tenantId },
    include: {
      lines: { orderBy: { position: 'asc' } },
      subscription: { select: { plan: { select: { name: true } } } },
    },
  });

  if (!invoice) {
    throw new NotFoundException(`Invoice with id=${id} not found`);
  }

  const snapshot =
    (invoice.snapshot as DocumentSnapshot | null) ??
    (await getDocumentContext(client, tenantId, invoice.customerId)).snapshot;
  const lines =
    invoice.lines.length > 0
      ? invoice.lines
      : [
          {
            description: subscriptionLineText(
              // Only the invoices older than the lines have none.
              invoice.subscription?.plan.name ?? invoice.invoiceNumber,
              invoice,
              snapshot.locale,
            ),
            quantity: 1,
            unitAmount: invoice.amountDue,
            discountAmount: 0,
            amount: invoice.amountDue,
            vatRate: null,
          },
        ];

  return {
    document: {
      kind: 'invoice',
      stamp: invoice.invoiceNumber.startsWith(SAMPLE_PREFIX)
        ? 'SAMPLE'
        : undefined,
      number: invoice.invoiceNumber,
      issuedAt: invoice.issuedAt,
      dueAt: invoice.dueAt,
      isOneOff: invoice.subscriptionId === null,
      periodStart: invoice.periodStart,
      periodLastDay: lastDayOf(invoice),
      currency: invoice.currency,
      snapshot,
      logo: await readLogo(client, tenantId, snapshot),
      lines,
      totals: totalsOf(lines),
    },
    isFrozen: invoice.snapshot !== null,
  };
}

/** The logo that a document prints, null without any. */
export async function readLogo(
  client: Client,
  tenantId: number,
  { look }: DocumentSnapshot,
): Promise<PrintedLogo | null> {
  if (!look?.logoId) {
    return null;
  }

  return client.documentLogo.findUniqueOrThrow({
    where: { id: look.logoId, tenantId },
    select: { content: true, width: true, height: true },
  });
}

export async function readCreditNote(
  client: Client,
  tenantId: number,
  id: number,
): Promise<IssuedDocument> {
  const creditNote = await client.creditNote.findFirst({
    where: { id, tenantId },
    include: { lines: { orderBy: { position: 'asc' } }, invoice: true },
  });

  if (!creditNote) {
    throw new NotFoundException(`Credit note with id=${id} not found`);
  }

  const { invoice } = creditNote;
  const snapshot = creditNote.snapshot as DocumentSnapshot;
  // The tax by rate depends on the credit notes before this one, which share
  // the same rounding.
  const earlier = await client.creditNoteLine.findMany({
    where: { tenantId, creditNote: { invoiceId: invoice.id, id: { lt: id } } },
  });

  return {
    document: {
      kind: 'creditNote',
      number: creditNote.creditNoteNumber,
      issuedAt: creditNote.issuedAt,
      reason: creditNote.reason,
      invoiceNumber: invoice.invoiceNumber,
      invoiceIssuedAt: invoice.issuedAt,
      periodStart: invoice.periodStart,
      periodLastDay: lastDayOf(invoice),
      currency: creditNote.currency,
      snapshot,
      logo: await readLogo(client, tenantId, snapshot),
      lines: creditNote.lines.map((line) => ({
        ...line,
        quantity: null,
        unitAmount: null,
        discountAmount: 0,
      })),
      totals: creditTotals(earlier, creditNote.lines),
    },
    isFrozen: true,
  };
}
