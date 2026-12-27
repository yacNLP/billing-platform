import { createHash } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { TenantContext } from '../common/tenant/tenant.context';
import { PrismaService } from '../prisma.service';
import { renderDocument } from './document-pdf';
import { readCreditNote, readInvoice } from './issued-documents';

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
    const stored = await this.prisma.storedDocument.findFirst({
      where: { invoiceId, tenantId },
    });

    if (stored) {
      return toPdf(stored);
    }

    const { document, isFrozen } = await readInvoice(
      this.prisma,
      tenantId,
      invoiceId,
    );

    return this.store(
      { tenantId, invoiceId },
      document.number,
      await renderDocument(document),
      isFrozen,
    );
  }

  async generateCreditNotePdf(
    invoiceId: number,
    creditNoteId: number,
  ): Promise<GeneratedInvoicePdf> {
    const tenantId = this.tenantContext.getTenantId();
    const creditNote = await this.prisma.creditNote.findFirst({
      where: { id: creditNoteId, invoiceId, tenantId },
      select: { document: true },
    });

    if (!creditNote) {
      throw new NotFoundException(
        `Credit note with id=${creditNoteId} not found`,
      );
    }

    if (creditNote.document) {
      return toPdf(creditNote.document);
    }

    const { document } = await readCreditNote(
      this.prisma,
      tenantId,
      creditNoteId,
    );

    return this.store(
      { tenantId, creditNoteId },
      document.number,
      await renderDocument(document),
      true,
    );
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
