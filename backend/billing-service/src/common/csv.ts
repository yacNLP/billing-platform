import type { Locale } from '../email/email-template';
import { minorUnitDigits } from './currencies';

/** An amount in minor units. */
type Money = { amount: number | null; currency: string };

export type CsvValue = string | number | Date | Money | null | undefined;

/**
 * What a spreadsheet opens directly: in French, it expects semicolons, and
 * commas in the amounts.
 */
export class CsvWriter {
  constructor(private readonly locale: Locale) {}

  /** The mark tells Excel that the file is in UTF-8. */
  header(names: string[]): string {
    return `\uFEFF${this.row(names)}`;
  }

  row(values: CsvValue[]): string {
    const separator = this.locale === 'fr' ? ';' : ',';

    return `${values.map((value) => quote(this.toText(value), separator)).join(separator)}\r\n`;
  }

  private toText(value: CsvValue): string {
    if (value === null || value === undefined) {
      return '';
    }

    if (typeof value === 'string') {
      return withoutFormula(value);
    }

    if (typeof value === 'number') {
      return String(value);
    }

    if (value instanceof Date) {
      return value.toISOString().slice(0, 10);
    }

    if (value.amount === null) {
      return '';
    }

    const digits = minorUnitDigits(value.currency);
    const text = (value.amount / 10 ** digits).toFixed(digits);

    return this.locale === 'fr' ? text.replace('.', ',') : text;
  }
}

function quote(text: string, separator: string): string {
  return text.includes(separator) || /["\r\n]/.test(text)
    ? `"${text.replace(/"/g, '""')}"`
    : text;
}

/** A spreadsheet would run a name such as =HYPERLINK(...). */
function withoutFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export class CsvFormatError extends Error {}

type CsvLine = { line: number; values: string[] };

/** The lines of a file, whose separator is found in the first one. */
export function parseCsv(content: Buffer): CsvLine[] {
  const text = decode(content).replace(/^\uFEFF/, '');
  const separator = findSeparator(text);
  const lines: CsvLine[] = [];
  let values: string[] = [];
  let value = '';
  let isQuoted = false;
  let line = 1;
  let startedAt = 1;

  const endLine = () => {
    values.push(value.trim());
    if (values.some((each) => each !== '')) {
      lines.push({ line: startedAt, values });
    }
    values = [];
    value = '';
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (char === '\n') {
      line += 1;
    }

    if (isQuoted) {
      if (char !== '"') {
        value += char;
      } else if (text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        isQuoted = false;
      }
    } else if (char === '"' && value.trim() === '') {
      value = '';
      isQuoted = true;
    } else if (char === separator) {
      values.push(value.trim());
      value = '';
    } else if (char === '\n') {
      endLine();
      startedAt = line;
    } else if (char !== '\r') {
      value += char;
    }
  }

  if (isQuoted) {
    throw new CsvFormatError(
      `The quote opened on line ${startedAt} is never closed`,
    );
  }

  endLine();

  return lines;
}

/** Excel still writes Windows-1252 in French, unless asked for UTF-8. */
function decode(content: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    return new TextDecoder('windows-1252').decode(content);
  }
}

function findSeparator(text: string): string {
  const [firstLine] = text.split('\n', 1);
  const count = (separator: string) => firstLine.split(separator).length;

  return [';', ',', '\t'].reduce((best, each) =>
    count(each) > count(best) ? each : best,
  );
}
