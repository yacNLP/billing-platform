import {
  creditNoteOf,
  invoiceOf,
  SAMPLES,
  SNAPSHOT,
} from '../../test/utils/e-invoice-samples';
import { decimal, renderCii } from './cii';
import { splitByRate } from './collected-amounts';
import { parseLifecycle } from './lifecycle';
import { missingItems } from './readiness';
import { routingOf } from './routing';
import { open, seal } from '../common/secret-box';

/** Whole files are checked with the official rules: see docs/e-invoicing.md. */
describe('electronic invoice', () => {
  const xmlOf = (name: string) => renderCii(...SAMPLES[name]);

  it('writes amounts exactly', () => {
    expect(
      [1, 99, 123_456_789, -250, 0].map((amount) => decimal(amount, 'EUR')),
    ).toEqual(['0.01', '0.99', '1234567.89', '-2.50', '0.00']);
    expect(decimal(1500, 'JPY')).toBe('1500');
  });

  it('escapes what a customer wrote', () => {
    const xml = renderCii(
      invoiceOf({ footer: 'a\u0000 <b> & "c"' }),
      SAMPLES.services[1],
    );
    expect(xml).toContain('Client &lt;Test&gt; &quot;SAS&quot;');
    expect(xml).toContain('a &lt;b&gt; &amp; &quot;c&quot;');
  });

  it.each([
    ['services', 'S', undefined],
    ['exempt', 'E', 'VATEX-FR-FRANCHISE'],
    ['reverse-charge', 'AE', 'VATEX-EU-AE'],
    ['goods-in-eu', 'K', 'VATEX-EU-IC'],
    ['outside-eu', 'G', 'VATEX-EU-G'],
  ])('says why %s has its VAT', (name, code, reason) => {
    const xml = xmlOf(name);
    expect(xml).toContain(`<ram:CategoryCode>${code}</ram:CategoryCode>`);
    expect(/<ram:ExemptionReasonCode>([^<]+)/.exec(xml)?.[1]).toBe(reason);
  });

  it('refuses what the platforms do not take', () => {
    expect(missingItems(invoiceOf())).toEqual([]);
    expect(missingItems(creditNoteOf())).toEqual([]);
    expect(missingItems({ ...invoiceOf(), snapshot: null })).toEqual([
      'SNAPSHOT',
    ]);
    expect(missingItems({ ...invoiceOf(), currency: 'USD' })).toEqual([
      'CURRENCY',
    ]);
    expect(missingItems(invoiceOf({}, [[1, 9900, 1234]]))).toEqual([
      'VAT_RATE',
    ]);
    expect(missingItems(invoiceOf({}, [[1, 0, 2000]]))).toEqual(['PRICE']);
    expect(missingItems(invoiceOf({ vatRegime: null }))).toEqual([
      'VAT_REGIME',
    ]);
  });

  it('only uses an electronic address of the company on the document', () => {
    const route = (electronicAddress: string | null) =>
      routingOf(SNAPSHOT, null, { electronicAddress })?.buyer.value;

    expect(route(null)).toBe('732829320');
    expect(route('732829320_COMPTA')).toBe('732829320_COMPTA');
    expect(route('303265045')).toBeUndefined();
  });

  it('splits payments by rate without losing a cent', () => {
    const { totals } = SAMPLES['several-rates'][0];
    const total = totals.amount;
    const paid = [1, 333, 1000, -500, total - 834];
    const sums = new Map<number, number>();
    let before = 0;

    for (const amount of paid) {
      const parts = splitByRate(totals, before, amount);
      expect(parts.reduce((sum, part) => sum + part.amount, 0)).toBe(amount);
      parts.forEach((part) =>
        sums.set(part.vatRate, (sums.get(part.vatRate) ?? 0) + part.amount),
      );
      before += amount;
    }

    expect([...sums]).toHaveLength(totals.groups.length);
    totals.groups.forEach(({ vatRate, amount, tax }) =>
      expect(sums.get(vatRate)).toBe(amount + tax),
    );
  });

  it('reads the time of Paris, in winter and in summer', () => {
    const read = (time: string) =>
      parseLifecycle(
        `<r:CrossDomainAcknowledgementAndResponse><AcknowledgementDocument><IssueDateTime><DateTimeString>${time}</DateTimeString></IssueDateTime><ReferenceReferencedDocument><IssuerAssignedID>007</IssuerAssignedID><ProcessConditionCode>205</ProcessConditionCode></ReferenceReferencedDocument></AcknowledgementDocument></r:CrossDomainAcknowledgementAndResponse>`,
      );

    expect(read('20270115120000')).toMatchObject({
      documentNumber: '007',
      code: 205,
      occurredAt: new Date('2027-01-15T11:00:00Z'),
    });
    expect(read('202707151200').occurredAt).toEqual(
      new Date('2027-07-15T10:00:00Z'),
    );
    expect(() => read('yesterday')).toThrow();
  });

  it('opens a secret with its key, for its company only', () => {
    const [key, other] = [Buffer.alloc(32, 1), Buffer.alloc(32, 2)];
    const sealed = seal('secret é', key, 1);

    expect(open(sealed, key, 1)).toBe('secret é');
    expect(seal('secret é', key, 1)).not.toBe(sealed);
    expect(() => open(sealed, key, 2)).toThrow();
    expect(() => open(sealed, other, 1)).toThrow();
  });
});
