import { BadRequestException } from '@nestjs/common';
import { NumberedDocument } from '@prisma/client';

/** The invoices of the sample data, which are nobody's. */
export const SAMPLE_PREFIX = 'DEMO-';

export type NumberFormat = {
  prefix: string;
  /** Written after the prefix. The numbers then start again at 1 each year. */
  hasYear: boolean;
  digits: number;
};

export const MIN_DIGITS = 3;
export const MAX_DIGITS = 9;
/**
 * With the year and 9 digits, a number has 29 characters at most: the electronic
 * invoices accept 35, among letters, digits, "-" and "/" (e-invoicing/readiness).
 */
export const MAX_PREFIX_LENGTH = 15;

/** What a company that chose nothing has. */
export function defaultFormat(
  tenantId: number,
  kind: NumberedDocument,
): NumberFormat {
  const letters = kind === NumberedDocument.INVOICE ? 'INV' : 'CN';

  return { prefix: `${letters}-${tenantId}-`, hasYear: false, digits: 6 };
}

export function formatNumber(
  { prefix, hasYear, digits }: NumberFormat,
  year: number,
  number: number,
): string {
  return `${prefix}${hasYear ? `${year}-` : ''}${String(number).padStart(digits, '0')}`;
}

/** Refuses what would be hard to read, or would lie about the year. */
export function assertFormat(format: NumberFormat, startNumber: number): void {
  const { prefix, digits } = format;

  if (
    !/^[A-Z0-9][A-Z0-9/-]*$/.test(prefix) ||
    prefix.length > MAX_PREFIX_LENGTH ||
    !/[A-Z]/.test(prefix)
  ) {
    throw new BadRequestException(
      'The prefix has 1 to 15 characters: capital letters, digits, "-" or "/", with at least one letter',
    );
  }

  if (/\d$/.test(prefix)) {
    throw new BadRequestException(
      'The prefix cannot end with a digit: it would be mistaken for the number',
    );
  }

  if (/(?<!\d)(19|20)\d\d(?!\d)/.test(prefix)) {
    throw new BadRequestException(
      'Do not write the year in the prefix: choose the option that adds it, which follows the year of each invoice',
    );
  }

  if (
    prefix.startsWith(SAMPLE_PREFIX) ||
    rootOf(prefix) === rootOf(SAMPLE_PREFIX)
  ) {
    throw new BadRequestException(
      'This prefix is reserved for the sample data',
    );
  }

  if (startNumber > 10 ** digits - 1) {
    throw new BadRequestException(
      'The first number has more digits than the format',
    );
  }
}

/**
 * True when two series could give the same number, or numbers that a reader
 * would confuse, such as FA-12 and FA/12.
 */
export function isAmbiguous(a: NumberFormat, b: NumberFormat): boolean {
  return (
    rootOf(a.prefix) === rootOf(b.prefix) ||
    looksLikeYearOf(a, b) ||
    looksLikeYearOf(b, a)
  );
}

/** INV-2026-, of the company 2026, is also INV- followed by the year. */
function looksLikeYearOf(a: NumberFormat, b: NumberFormat): boolean {
  return (
    a.hasYear &&
    b.prefix.startsWith(a.prefix) &&
    /^\d{4}-/.test(b.prefix.slice(a.prefix.length))
  );
}

const rootOf = (prefix: string) => prefix.replace(/[^A-Z0-9]/g, '');
