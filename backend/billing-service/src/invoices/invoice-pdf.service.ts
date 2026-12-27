import { createHash } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { renderDocument } from './document-pdf';
import { DocumentSnapshot, getDocumentContext } from './invoice-snapshot';
import { creditTotals, InvoiceTotals, totalsOf } from './invoice-tax';
import { lastDayOf, subscriptionLineText } from './issue-invoice';

export type GeneratedInvoicePdf = {
  buffer: Buffer;
  filename: string;
};

/**
 * The PDF of an issued document is generated once, from what was frozen with
 * it, then stored: everybody receives the same file, whatever changed since.
 */
@Injectable()
export class InvoicePdfService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContext,
  ) {}

  async generateInvoicePdf(invoiceId: number): Promise<GeneratedInvoicePdf> {
    const tenantId = this.tenantContext.getTenantId();
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, tenantId },
      include: {
        document: true,
        lines: { orderBy: { position: 'asc' } },
        subscription: { select: { plan: { select: { name: true } } } },
      },
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice with id=${invoiceId} not found`);
    }

    if (invoice.document) {
      return toPdf(invoice.document);
    }

    // Older than the frozen data, so it follows the current settings and is not
    // stored.
    const snapshot =
      (invoice.snapshot as DocumentSnapshot | null) ??
      (await getDocumentContext(this.prisma, tenantId, invoice.customerId))
        .snapshot;
    const lines =
      invoice.lines.length > 0
        ? invoice.lines
        : [
            {
              description: subscriptionLineText(
                invoice.subscription.plan.name,
                invoice,
                snapshot.locale,
              ),
              quantity: 1,
              unitAmount: invoice.amountDue,
              amount: invoice.amountDue,
              vatRate: null,
            },
          ];
    const buffer = await renderDocument({
      kind: 'invoice',
      number: invoice.invoiceNumber,
      issuedAt: invoice.issuedAt,
      dueAt: invoice.dueAt,
      periodStart: invoice.periodStart,
      periodLastDay: lastDayOf(invoice),
      currency: invoice.currency,
      snapshot,
      lines,
      totals: totalsOf(lines),
    });

    return this.store(
      { tenantId, invoiceId },
      invoice.invoiceNumber,
      buffer,
      invoice.snapshot !== null,
    );
  }

  async generateCreditNotePdf(
    invoiceId: number,
    creditNoteId: number,
  ): Promise<GeneratedInvoicePdf> {
    const tenantId = this.tenantContext.getTenantId();
    const creditNote = await this.prisma.creditNote.findFirst({
      where: { id: creditNoteId, invoiceId, tenantId },
      include: {
        document: true,
        lines: { orderBy: { position: 'asc' } },
        invoice: { select: { invoiceNumber: true, issuedAt: true } },
      },
    });

    if (!creditNote) {
      throw new NotFoundException(
        `Credit note with id=${creditNoteId} not found`,
      );
    }

    if (creditNote.document) {
      return toPdf(creditNote.document);
    }

    const buffer = await renderDocument({
      kind: 'creditNote',
      number: creditNote.creditNoteNumber,
      issuedAt: creditNote.issuedAt,
      reason: creditNote.reason,
      invoiceNumber: creditNote.invoice.invoiceNumber,
      invoiceIssuedAt: creditNote.invoice.issuedAt,
      currency: creditNote.currency,
      snapshot: creditNote.snapshot as DocumentSnapshot,
      lines: creditNote.lines.map((line) => ({
        ...line,
        quantity: null,
        unitAmount: null,
      })),
      totals: await this.creditedTotals(creditNote),
    });

    return this.store(
      { tenantId, creditNoteId },
      creditNote.creditNoteNumber,
      buffer,
      true,
    );
  }

  /**
   * The tax by rate of a credit note depends on the ones before it, which share
   * the same rounding.
   */
  private async creditedTotals(
    creditNote: Prisma.CreditNoteGetPayload<{ include: { lines: true } }>,
  ): Promise<InvoiceTotals> {
    const earlier = await this.prisma.creditNoteLine.findMany({
      where: {
        tenantId: creditNote.tenantId,
        creditNote: {
          invoiceId: creditNote.invoiceId,
          id: { lt: creditNote.id },
        },
      },
    });

    return creditTotals(earlier, creditNote.lines);
  }

  private async store(
    owner: { tenantId: number; invoiceId?: number; creditNoteId?: number },
    number: string,
    buffer: Buffer,
    isFinal: boolean,
  ): Promise<GeneratedInvoicePdf> {
    const filename = `${number.replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`;

    if (!isFinal) {
      return { buffer, filename };
    }

    const { invoiceId, creditNoteId } = owner;
    // Of two simultaneous downloads, the first one decides.
    await this.prisma.storedDocument.createMany({
      data: {
        ...owner,
        filename,
        content: new Uint8Array(buffer),
        sha256: createHash('sha256').update(buffer).digest('hex'),
      },
      skipDuplicates: true,
    });

    return toPdf(
      await this.prisma.storedDocument.findUniqueOrThrow({
        where: invoiceId ? { invoiceId } : { creditNoteId },
      }),
    );
  }
}

function toPdf(document: {
  content: Uint8Array;
  filename: string;
}): GeneratedInvoicePdf {
  return {
    buffer: Buffer.from(document.content),
    filename: document.filename,
  };
}
