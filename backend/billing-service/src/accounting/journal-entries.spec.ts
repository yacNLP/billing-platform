import { DEFAULT_ACCOUNTS } from './accounting-settings';
import { type JournalEntry, JournalEntryFactory } from './journal-entries';
import { writeJournal } from './journal-file';

const DAY = new Date('2027-02-28T23:59:59.000Z');
const buyer = {
  customerId: 7,
  customer: { name: 'Café\t"Zoé"' },
  snapshot: null,
};
const factory = new JournalEntryFactory({
  ...DEFAULT_ACCOUNTS,
  salesAbroadAccount: '706900',
});
const invoice = (
  lines: { amount: number; vatRate: number | null }[],
  snapshot: object | null = null,
) => ({
  ...buyer,
  invoiceNumber: 'INV-1',
  issuedAt: DAY,
  amountDue: 12_345,
  snapshot,
  lines,
});
/** Positive for a debit. */
const movements = ({ lines }: JournalEntry) =>
  lines.map(({ account, credit, debit }) => [account, debit - credit]);
const sum = (entry: JournalEntry) =>
  movements(entry).reduce((total, [, amount]) => total + Number(amount), 0);

describe('Journal entries', () => {
  it('splits an invoice by rate of VAT', () => {
    const entry = factory.invoice(
      invoice([
        { amount: 1000, vatRate: 2000 },
        { amount: 333, vatRate: 550 },
        { amount: -100, vatRate: 2000 },
      ]),
    );

    expect(movements(entry)).toEqual(
      expect.arrayContaining([
        ['411000', 1431],
        ['706000', -900],
        ['445710', -180],
        ['706000', -333],
        ['445710', -18],
      ]),
    );
    expect(sum(entry)).toBe(0);
  });

  it('has no VAT line without VAT, and separates the sales abroad', () => {
    expect(
      movements(
        factory.invoice(
          invoice([{ amount: 1000, vatRate: 0 }], {
            vatTreatment: 'OUTSIDE_EU',
          }),
        ),
      ),
    ).toEqual([
      ['411000', 1000],
      ['706900', -1000],
    ]);
    // An older invoice, without lines.
    expect(movements(factory.invoice(invoice([])))).toEqual([
      ['411000', 12_345],
      ['706000', -12_345],
    ]);
  });

  it('gives back exactly the VAT of the invoice in several credit notes', () => {
    const lines = [{ amount: 333, vatRate: 2000 }];
    const parts = [
      { amount: 111, vatRate: 2000 },
      { amount: 111, vatRate: 2000 },
      { amount: 111, vatRate: 2000 },
    ];
    const entries = [
      factory.invoice(invoice(lines)),
      ...parts.map((part, index) =>
        factory.creditNote({
          creditNoteNumber: `CN-${index}`,
          issuedAt: DAY,
          amount: 0,
          lines: [part],
          earlierLines: parts.slice(0, index),
          invoice: invoice(lines),
        }),
      ),
    ];
    const balances = new Map<unknown, number>();

    for (const [account, amount] of entries.flatMap(movements)) {
      balances.set(account, (balances.get(account) ?? 0) + Number(amount));
    }

    expect(entries.map(sum)).toEqual([0, 0, 0, 0]);
    expect([...balances.values()]).toEqual([0, 0, 0]);
  });

  it('separates the fee of an online payment, kept after a cancellation', () => {
    const money = { id: 3, amount: 1200, isOnline: true, invoice: invoice([]) };

    expect(
      movements(factory.payment({ ...money, date: DAY, fee: 34 })),
    ).toEqual([
      ['517000', 1166],
      ['627000', 34],
      ['411000', -1200],
    ]);
    expect(movements(factory.canceledPayment(money, DAY))).toEqual([
      ['411000', 1200],
      ['517000', -1200],
    ]);
    expect(movements(factory.refund(money, DAY))).toEqual([
      ['411000', 1200],
      ['517000', -1200],
    ]);
    expect(movements(factory.refund(money, DAY, true))).toEqual([
      ['411000', -1200],
      ['517000', 1200],
    ]);
  });

  it('writes one line per movement, in the layout of the FEC', () => {
    const entry = factory.invoice(invoice([{ amount: 1000, vatRate: 2000 }]));
    const write = (currency: string) =>
      writeJournal([entry, entry], DEFAULT_ACCOUNTS, currency, 'FEC')
        .split('\r\n')
        .map((line) => line.split('\t'));
    const rows = write('EUR');

    expect(rows).toHaveLength(8);
    expect(rows.slice(0, 7).every((row) => row.length === 18)).toBe(true);
    expect(rows[1]).toEqual([
      'VT',
      'Journal des ventes',
      '1',
      '20270228',
      '411000',
      'Clients',
      'C7',
      'Café "Zoé"',
      'INV-1',
      '20270228',
      'Facture INV-1 Café "Zoé"',
      '12,00',
      '0,00',
      '',
      '',
      '',
      '',
      '',
    ]);
    expect(rows[4][2]).toBe('2');
    expect(write('JPY')[1][11]).toBe('1200');
    expect(write('KWD')[1][11]).toBe('1,200');
  });
});
