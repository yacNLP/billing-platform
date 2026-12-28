import { BadRequestException } from '@nestjs/common';
import { VatRegime } from '@prisma/client';
import type { InvoiceLineInput } from './issue-invoice';

/** What the types of the lines do not check. */
export function assertLines(
  lines: InvoiceLineInput[],
  vatRegime: VatRegime | null,
): void {
  if (lines.length === 0) {
    throw new BadRequestException('An invoice needs at least one line');
  }

  if (
    lines.some(({ vatRate }) => vatRate) &&
    vatRegime !== VatRegime.STANDARD
  ) {
    throw new BadRequestException(
      'The company does not bill the VAT: no line can have a rate',
    );
  }

  if (
    lines.some(
      ({ discountAmount = 0, quantity, unitAmount }) =>
        discountAmount >= quantity * unitAmount,
    )
  ) {
    throw new BadRequestException(
      'The discount must be lower than the price of the line',
    );
  }
}
