import type { CreditNote, CreditNoteLine } from '@prisma/client';
import type { DocumentSnapshot } from '../invoices/invoice-snapshot';
import {
  creditTotals,
  type InvoiceTotals,
  totalsOf,
} from '../invoices/invoice-tax';
import type { AccountingSettingsView } from './accounting-settings';

/** In French: these entries are made for a French chart of accounts. */
const LABELS = {
  customers: 'Clients',
  sales: 'Prestations de services et ventes',
  salesAbroad: 'Ventes sans TVA à l’étranger',
  tax: 'TVA collectée',
  bank: 'Banque',
  onlinePayments: 'Paiements en ligne',
  fees: 'Frais sur paiements en ligne',
} as const;

export type AccountRole = keyof typeof LABELS;
type Party = { id: number; name: string };

export type EntryLine = {
  account: string;
  accountLabel: string;
  /** Only on the account of the customers. */
  customer: Party | null;
  /** In minor units. One of them is zero. */
  debit: number;
  credit: number;
};

export type JournalEntry = {
  journal: 'SALES' | 'BANK';
  date: Date;
  /** The document that proves it. */
  piece: string;
  pieceDate: Date;
  label: string;
  /** Their debits and credits are equal. */
  lines: EntryLine[];
};

/** Debited when positive, credited when negative. */
type Movement = [role: AccountRole, amount: number];

type Buyer = {
  customerId: number;
  customer: { name: string };
  /** The one of the invoice. Null for an older one. */
  snapshot: unknown;
};
type Line = { amount: number; vatRate: number | null };
type SoldInvoice = Buyer & {
  invoiceNumber: string;
  issuedAt: Date;
  amountDue: number;
  lines: Line[];
};
type Correction = Pick<
  CreditNote,
  'creditNoteNumber' | 'issuedAt' | 'amount'
> & {
  lines: Pick<CreditNoteLine, 'amount' | 'vatRate'>[];
  /** Those of the credit notes made before on the same invoice. */
  earlierLines: Pick<CreditNoteLine, 'amount' | 'vatRate'>[];
  invoice: Buyer & { invoiceNumber: string };
};
type Money = {
  id: number;
  amount: number;
  invoice: Buyer & { invoiceNumber: string };
};
type ReceivedPayment = Money & {
  date: Date;
  isOnline: boolean;
  /** What the payment service kept, once known. */
  fee: number;
};

/**
 * Turns what RevenueOps recorded into double entries. Nothing is ever taken out
 * of the past: a cancellation is a reverse entry on its own day.
 */
export class JournalEntryFactory {
  constructor(private readonly settings: AccountingSettingsView) {}

  invoice(invoice: SoldInvoice): JournalEntry {
    return this.sale(
      invoice,
      totalsOf(
        invoice.lines.length > 0
          ? invoice.lines
          : [{ amount: invoice.amountDue, vatRate: null }],
      ),
      1,
      {
        date: invoice.issuedAt,
        piece: invoice.invoiceNumber,
        label: `Facture ${invoice.invoiceNumber}`,
      },
    );
  }

  /** An older version voided invoices without a credit note. */
  voidedInvoice(invoice: SoldInvoice, voidedAt: Date): JournalEntry {
    const entry = this.invoice(invoice);

    return {
      ...entry,
      date: voidedAt,
      label: `Annulation ${entry.label}`,
      lines: entry.lines.map((line) => ({
        ...line,
        debit: line.credit,
        credit: line.debit,
      })),
    };
  }

  creditNote(creditNote: Correction): JournalEntry {
    const { creditNoteNumber, earlierLines, invoice, issuedAt } = creditNote;
    const lines =
      creditNote.lines.length > 0
        ? creditNote.lines
        : [{ amount: creditNote.amount, vatRate: null }];

    return this.sale(invoice, creditTotals(earlierLines, lines), -1, {
      date: issuedAt,
      piece: creditNoteNumber,
      label: `Avoir ${creditNoteNumber} sur ${invoice.invoiceNumber}`,
    });
  }

  payment(payment: ReceivedPayment): JournalEntry {
    const { amount, date, fee, id, invoice, isOnline } = payment;

    return this.entry(
      'BANK',
      {
        date,
        piece: `P-${id}`,
        label: `Règlement ${invoice.invoiceNumber}`,
      },
      invoice,
      [
        [accountOfMoney(isOnline), amount - fee],
        ['fees', fee],
        ['customers', -amount],
      ],
    );
  }

  /** The payment service keeps its fee. */
  canceledPayment(payment: Money & { isOnline: boolean }, date: Date) {
    const { amount, id, invoice, isOnline } = payment;

    return this.entry(
      'BANK',
      {
        date,
        piece: `P-${id}`,
        label: `Annulation règlement ${invoice.invoiceNumber}`,
      },
      invoice,
      [
        ['customers', amount],
        [accountOfMoney(isOnline), -amount],
      ],
    );
  }

  refund(
    refund: Money & { isOnline: boolean },
    date: Date,
    isCanceled = false,
  ): JournalEntry {
    const { id, invoice, isOnline } = refund;
    const amount = isCanceled ? -refund.amount : refund.amount;

    return this.entry(
      'BANK',
      {
        date,
        piece: `R-${id}`,
        label: `${isCanceled ? 'Annulation remboursement' : 'Remboursement'} ${invoice.invoiceNumber}`,
      },
      invoice,
      [
        ['customers', amount],
        [accountOfMoney(isOnline), -amount],
      ],
    );
  }

  private sale(
    buyer: Buyer,
    totals: InvoiceTotals,
    sign: 1 | -1,
    header: Header,
  ): JournalEntry {
    const treatment = snapshotOf(buyer)?.vatTreatment;
    const sales =
      treatment && treatment !== 'DOMESTIC' ? 'salesAbroad' : 'sales';
    // Without a VAT regime, the whole amount is a sale.
    const sold: Movement[] =
      totals.groups.length > 0
        ? totals.groups.flatMap(({ amount, tax }): Movement[] => [
            [sales, -sign * amount],
            ['tax', -sign * tax],
          ])
        : [[sales, -sign * totals.amount]];

    return this.entry('SALES', header, buyer, [
      ['customers', sign * totals.amount],
      ...sold,
    ]);
  }

  private entry(
    journal: JournalEntry['journal'],
    header: Header,
    buyer: Buyer,
    movements: Movement[],
  ): JournalEntry {
    // As on the invoice: a new name must not change the entries already given.
    const name = snapshotOf(buyer)?.buyer?.name ?? buyer.customer.name;

    return {
      journal,
      ...header,
      label: `${header.label} ${name}`,
      pieceDate: header.date,
      lines: movements
        .filter(([, amount]) => amount !== 0)
        .map(([role, amount]) => ({
          account: this.settings[`${role}Account`],
          accountLabel: LABELS[role],
          customer:
            role === 'customers' ? { id: buyer.customerId, name } : null,
          debit: Math.max(amount, 0),
          credit: Math.max(-amount, 0),
        })),
    };
  }
}

type Header = { date: Date; piece: string; label: string };

function snapshotOf({ snapshot }: Buyer): Partial<DocumentSnapshot> | null {
  return snapshot as Partial<DocumentSnapshot> | null;
}

function accountOfMoney(isOnline: boolean): AccountRole {
  return isOnline ? 'onlinePayments' : 'bank';
}
