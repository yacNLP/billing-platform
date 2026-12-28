import { LOCALES } from '../email/email-template';
import {
  checkWording,
  DEFAULT_WORDINGS,
  fillWording,
  WORDING_KINDS,
  WordingValues,
} from './email-wordings';
import { EmailContext, invoiceEmail } from './invoice-emails';

const VALUES: WordingValues = {
  customerName: 'Zoé & fils',
  companyName: 'Studio',
  invoiceNumber: 'INV-1-000001',
  amountDue: '12,00 €',
  invoiceTotal: '24,00 €',
  issueDate: '1 mars 2026',
  dueDate: '31 mars 2026',
};
const check = (text: string, subject = 'Facture') =>
  checkWording('invoice', { subject, text });

describe('Email wordings', () => {
  it('accepts its own default texts', () => {
    for (const locale of LOCALES) {
      for (const kind of WORDING_KINDS) {
        const wording = DEFAULT_WORDINGS[locale][kind];
        expect(checkWording(kind, wording)).toEqual(wording);
      }
    }
  });

  it.each([
    'Bonjour {{ customerName }},\n\nMerci 👩‍💻 !',
    'Tel: 01 23 45 67 89, 9h-18h. Total 1.250,50 €',
    'S.A.R.L. Dupont, p. 12, etc.',
    'Écrivez à compta@agence-web.fr',
    'Remise <3 pour {{customerName}} & co',
  ])('accepts %j', (text) => {
    expect(check(text).text).toBe(text);
  });

  it.each([
    'https://evil.example',
    'HTTP://EVIL.EXAMPLE',
    'www.evil',
    'Payez sur evil.com',
    'Payez sur evil.com/facture',
    'evil。com',
    'ｅｖｉｌ．ｃｏｍ',
    'evil.xn--p1ai',
    'evil.{{customerName}}',
    '{{customerName}}.com',
    '<a href="https://evil.example">ici</a>',
    '<a href="javascript:alert(1)">ici</a>',
    'https://a@evil.example',
  ])('refuses the link of %j', (text) => {
    expect(() => check(text)).toThrow('Links are not allowed');
    expect(() => check('Bonjour', text)).toThrow('Links are not allowed');
    expect(() => checkWording('signature', { subject: null, text })).toThrow(
      'Links are not allowed',
    );
  });

  it.each([
    ['{{password}}', 'Unknown variable: password'],
    ['{{constructor}}', 'Unknown variable: constructor'],
    ['{{}}', 'Unknown variable: {{}}'],
    ['{{customerName}', 'A variable is not closed'],
    ['customerName}}', 'A variable is not closed'],
    ['a\u202eb', 'invisible characters'],
    ['a\u0000b', 'invisible characters'],
    ['', 'needs a subject and a text'],
  ])('refuses %j', (text, reason) => {
    expect(() => check(text)).toThrow(reason);
  });

  it('keeps the subject on one line', () => {
    expect(() => check('Bonjour', 'Facture\r\nBcc: x@example.com')).toThrow(
      'The subject must be on one line',
    );
    expect(() => check('Bonjour', 'Facture\u2028Bcc: x')).toThrow(
      'invisible characters',
    );
    const { subject } = fillWording(
      { subject: 'Pour {{customerName}}', text: '' },
      { ...VALUES, customerName: 'A\r\nBcc: x@example.com' },
    );
    expect(subject).toBe('Pour A Bcc: x@example.com');
  });

  it('puts the values in once, and never makes a link of a name', () => {
    const { subject, paragraphs } = fillWording(
      { subject: '{{customerName}}', text: '{{customerName}}\nA\n\nB' },
      { ...VALUES, customerName: '{{amountDue}} https://evil.example/x' },
    );

    expect(subject).toContain('{{amountDue}}');
    expect(subject).not.toMatch(/https:\/\/|evil\.example/);
    expect(subject.replace(/\u2060/g, '')).toBe(
      '{{amountDue}} https://evil.example/x',
    );
    expect(paragraphs).toHaveLength(2);
  });

  it('keeps the sender, the button and the automatic charge around it', () => {
    const context: EmailContext = {
      locale: 'fr',
      sender: 'Studio',
      customerName: '<b>Zoé</b>',
      invoice: {
        invoiceNumber: 'INV-1-000001',
        amountDue: 2400,
        amountPaid: 1200,
        amountCredited: 0,
        currency: 'EUR',
        issuedAt: new Date('2026-03-01'),
        dueAt: new Date('2026-03-31'),
      },
      wordings: {
        invoice: {
          subject: 'Pour {{customerName}}',
          text: 'Reste {{amountDue}} sur {{invoiceTotal}},\nmerci.',
        },
        signature: { subject: null, text: 'Paul\n{{companyName}}' },
      },
      payUrl: 'https://app.example/i/secret',
    };
    const { html, subject, text } = invoiceEmail(context, 'Visa 4242');

    expect(subject).toBe('Pour <b>Zoé</b>');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;Zoé&lt;/b&gt;');
    expect(html).toContain('href="https://app.example/i/secret"');
    expect(html).toContain('Paul<br>Studio');
    expect(text.replace(/[\u202f\u00a0]/g, ' ')).toContain(
      'Reste 12,00 € sur 24,00 €,\nmerci.',
    );
    expect(text).toContain('prélevés automatiquement');
    expect(text).toContain('https://app.example/i/secret');
    expect(text.endsWith('\n\nStudio')).toBe(true);
  });
});
