import { BadRequestException } from '@nestjs/common';
import type { Locale } from '../email/email-template';

/** The emails that a company can write itself, and what ends all of them. */
export const WORDING_KINDS = [
  'invoice',
  'reminder_before_due',
  'reminder_after_due',
  'signature',
] as const;
export type WordingKind = (typeof WORDING_KINDS)[number];

/** Written {{customerName}}. Any other one is refused. */
export const WORDING_VARIABLES = [
  'customerName',
  'companyName',
  'invoiceNumber',
  'amountDue',
  'invoiceTotal',
  'issueDate',
  'dueDate',
] as const;
export type WordingVariable = (typeof WORDING_VARIABLES)[number];
export type WordingValues = Record<WordingVariable, string>;

/** Null for the signature, which has no subject. */
export type Wording = { subject: string | null; text: string };

export const MAX_SUBJECT_LENGTH = 150;
export const MAX_TEXT_LENGTH = 3000;
const MAX_SIGNATURE_LENGTH = 500;

export const DEFAULT_WORDINGS: Record<Locale, Record<WordingKind, Wording>> = {
  fr: {
    invoice: {
      subject: 'Facture {{invoiceNumber}}',
      text: `Bonjour,

Vous trouverez ci-jointe la facture {{invoiceNumber}} de {{companyName}}.

Montant à régler : {{amountDue}}, au plus tard le {{dueDate}}.

Merci.`,
    },
    reminder_before_due: {
      subject: 'Facture {{invoiceNumber}} à régler le {{dueDate}}',
      text: `Bonjour,

La facture {{invoiceNumber}} arrive à échéance le {{dueDate}}. Il reste {{amountDue}} à payer.

Vous la trouverez en pièce jointe. Si votre règlement est en cours, ne tenez pas compte de ce message.

Merci.`,
    },
    reminder_after_due: {
      subject: 'Rappel : facture {{invoiceNumber}} en attente de règlement',
      text: `Bonjour,

Sauf erreur de notre part, la facture {{invoiceNumber}}, échue le {{dueDate}}, n'est pas entièrement réglée. Il reste {{amountDue}} à payer.

Vous la trouverez en pièce jointe. Si votre règlement est en cours, ne tenez pas compte de ce message.

Merci.`,
    },
    signature: { subject: null, text: '' },
  },
  en: {
    invoice: {
      subject: 'Invoice {{invoiceNumber}}',
      text: `Hello,

Please find invoice {{invoiceNumber}} from {{companyName}} attached.

Amount to pay: {{amountDue}}, by {{dueDate}}.

Thank you.`,
    },
    reminder_before_due: {
      subject: 'Invoice {{invoiceNumber}} is due on {{dueDate}}',
      text: `Hello,

Invoice {{invoiceNumber}} is due on {{dueDate}}. {{amountDue}} remains to be paid.

You will find it attached. If your payment is on its way, please ignore this message.

Thank you.`,
    },
    reminder_after_due: {
      subject: 'Reminder: invoice {{invoiceNumber}} is awaiting payment',
      text: `Hello,

Unless we are mistaken, invoice {{invoiceNumber}}, due on {{dueDate}}, is not fully paid. {{amountDue}} remains to be paid.

You will find it attached. If your payment is on its way, please ignore this message.

Thank you.`,
    },
    signature: { subject: null, text: '' },
  },
};

const VARIABLE = /\{\{\s*(\w+)\s*\}\}/g;
const ANY_VARIABLE = /\{\{([^{}]*)\}\}/g;
const EMAIL_ADDRESS = /[\p{L}\d._%+-]+@(?:[\p{L}\d-]+\.)+[\p{L}\d-]{2,}/gu;
// Mail programs turn all of these into links, "example.com" included.
const LINK =
  /(?:[a-z][a-z\d+.-]*:\/\/|\b(?:javascript|mailto):|\bwww\.|[\p{L}\d]\.(?:[\p{L}\d-]+\.)*(?:\p{L}{2,}|xn--[\p{L}\d-]+)(?![\p{L}\d]))/iu;
// Control and invisible characters, which can hide or reorder a text. The
// emojis need the joiner.
const HIDDEN = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/** The text to keep, or why it cannot be sent to the customers of a company. */
export function checkWording(kind: WordingKind, typed: Wording): Wording {
  const text = clean(typed.text);

  if (kind === 'signature') {
    if (text.length > MAX_SIGNATURE_LENGTH) {
      throw new BadRequestException(
        `The signature has ${MAX_SIGNATURE_LENGTH} characters at most`,
      );
    }

    return { subject: null, text: checkContent(text) };
  }

  const subject = clean(typed.subject ?? '');

  if (!subject || !text) {
    throw new BadRequestException('An email needs a subject and a text');
  }

  // A header of the email: a second line could add others.
  if (subject.includes('\n')) {
    throw new BadRequestException('The subject must be on one line');
  }

  return { subject: checkContent(subject), text: checkContent(text) };
}

function clean(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[ \u00a0]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function checkContent(value: string): string {
  for (const [, name] of value.matchAll(ANY_VARIABLE)) {
    if (!isVariable(name.trim())) {
      throw new BadRequestException(
        `Unknown variable: ${name.trim() || '{{}}'}`,
      );
    }
  }

  if (/\{\{|\}\}/.test(value.replace(VARIABLE, ''))) {
    throw new BadRequestException(
      'A variable is not closed: write it between {{ and }}',
    );
  }

  if (value.replace(/[\n\u200d]/g, '').search(HIDDEN) !== -1) {
    throw new BadRequestException('The text has invisible characters');
  }

  // A variable counts as letters: it could complete the name of a site.
  if (hasLink(value.replace(VARIABLE, 'xx'))) {
    throw new BadRequestException(
      'Links are not allowed: the email adds the one of the invoice itself',
    );
  }

  return value;
}

function hasLink(value: string): boolean {
  const visible = value.normalize('NFKC').replace(/[\p{Cf}。]/gu, (char) =>
    // Read as a dot by the browsers.
    char === '。' ? '.' : '',
  );

  return (
    visible.includes('://') || LINK.test(visible.replace(EMAIL_ADDRESS, ' '))
  );
}

function isVariable(name: string): name is WordingVariable {
  return (WORDING_VARIABLES as readonly string[]).includes(name);
}

/** Once only: a value that looks like a variable stays as it is. */
export function fillWording(
  { subject, text }: Wording,
  values: WordingValues,
): { subject: string; paragraphs: string[] } {
  const fill = (template: string) =>
    template.replace(VARIABLE, (_, name: WordingVariable) =>
      toPlain(values[name]),
    );

  return {
    subject: fill(subject ?? ''),
    paragraphs: fill(text)
      .split('\n\n')
      .filter((paragraph) => paragraph.trim()),
  };
}

/** The names are typed as well: on one line, and never a link to click. */
function toPlain(value: string): string {
  const line = value.replace(/\s+/g, ' ').replace(HIDDEN, '').trim();

  // Invisible, the word joiner keeps the mail programs from making the link.
  return hasLink(line) ? line.replace(/[.:](?=\S)/g, '$&\u2060') : line;
}
