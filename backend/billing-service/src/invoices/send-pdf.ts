import type { Response } from 'express';
import type { GeneratedInvoicePdf } from './invoice-pdf.service';

export function sendPdf(response: Response, pdf: GeneratedInvoicePdf): void {
  response.setHeader('Content-Type', 'application/pdf');
  response.setHeader(
    'Content-Disposition',
    `inline; filename="${pdf.filename}"`,
  );
  response.send(pdf.buffer);
}
