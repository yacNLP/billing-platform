import { CsvWriter } from '../common/csv';
import { minorUnitDigits } from '../common/currencies';
import type { AccountingSettingsView } from './accounting-settings';
import type { JournalEntry } from './journal-entries';

export const FILE_FORMATS = ['FEC', 'CSV'] as const;
export type FileFormat = (typeof FILE_FORMATS)[number];

/** The names and the order of the article A. 47 A-1 of the tax procedures. */
const COLUMNS = [
  'JournalCode',
  'JournalLib',
  'EcritureNum',
  'EcritureDate',
  'CompteNum',
  'CompteLib',
  'CompAuxNum',
  'CompAuxLib',
  'PieceRef',
  'PieceDate',
  'EcritureLib',
  'Debit',
  'Credit',
  'EcritureLet',
  'DateLet',
  'ValidDate',
  'Montantdevise',
  'Idevise',
];

/**
 * The entries in the layout of the French FEC, which the accounting software
 * read. It is not the FEC of the company: that one holds the whole accounts,
 * validated, and comes from its accounting software.
 */
export function writeJournal(
  entries: JournalEntry[],
  settings: AccountingSettingsView,
  currency: string,
  format: FileFormat,
): string {
  const digits = minorUnitDigits(currency);
  const amount = (value: number) =>
    (value / 10 ** digits).toFixed(digits).replace('.', ',');
  const csv = new CsvWriter('fr');
  const write = (values: string[]) =>
    format === 'CSV'
      ? csv.row(values)
      : `${values.map((value) => value.replace(/\s+/g, ' ').trim()).join('\t')}\r\n`;
  const journals = {
    SALES: [settings.salesJournal, 'Journal des ventes'],
    BANK: [settings.bankJournal, 'Journal de banque'],
  };
  const rows = entries.flatMap(({ lines, ...entry }, index) =>
    lines.map((line) =>
      write([
        ...journals[entry.journal],
        String(index + 1),
        day(entry.date),
        line.account,
        line.accountLabel,
        line.customer ? `C${line.customer.id}` : '',
        line.customer?.name ?? '',
        entry.piece,
        day(entry.pieceDate),
        entry.label,
        amount(line.debit),
        amount(line.credit),
        // Matching and validation are the work of the accountant.
        '',
        '',
        '',
        '',
        '',
      ]),
    ),
  );

  return (
    (format === 'CSV' ? csv.header(COLUMNS) : write(COLUMNS)) + rows.join('')
  );
}

function day(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, '');
}
