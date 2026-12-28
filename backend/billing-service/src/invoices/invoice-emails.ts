import type { Invoice } from '@prisma/client';
import { minorUnitDigits } from '../common/currencies';
import { Locale, renderEmail } from '../email/email-template';
import {
  DEFAULT_WORDINGS,
  fillWording,
  Wording,
  WordingKind,
  WordingValues,
} from './email-wordings';
import { remainingAmount } from './invoice-settlement';

type RenderedEmail = { subject: string; text: string; html: string };

type BilledInvoice = Pick<
  Invoice,
  | 'invoiceNumber'
  | 'amountDue'
  | 'amountPaid'
  | 'amountCredited'
  | 'currency'
  | 'issuedAt'
  | 'dueAt'
>;

/** What the company wrote itself, by kind. The others keep the default text. */
export type CustomWordings = Partial<Record<WordingKind, Wording>>;

export type EmailContext = {
  locale: Locale;
  /** The company, always shown at the top and at the end. */
  sender: string;
  customerName: string;
  invoice: BilledInvoice;
  wordings: CustomWordings;
  /** Where the customer can see and pay the invoice, when they can. */
  payUrl: string | null;
};

const CHARGE_NOTICE: Record<
  Locale,
  (amount: string, date: string, method: string) => string
> = {
  fr: (amount, date, method) =>
    `Comme convenu, ${amount} seront prélevés automatiquement à partir du ${date} avec votre moyen de paiement ${method}. Vous n'avez rien à faire.`,
  en: (amount, date, method) =>
    `As agreed, ${amount} will be charged automatically from ${date} with your payment method ${method}. There is nothing to do.`,
};

export function invoiceEmail(
  context: EmailContext,
  autoPayMethod: string | null,
): RenderedEmail {
  const { locale, payUrl, wordings } = context;
  const { amountDue, dueDate } = valuesOf(context);

  return write(
    context,
    'invoice',
    payUrl !== null && autoPayMethod !== null
      ? (paragraphs) => {
          const notice = CHARGE_NOTICE[locale](
            amountDue,
            dueDate,
            autoPayMethod,
          );

          // The company cannot forget to announce it. The default text says it
          // in place of how to pay.
          return wordings.invoice
            ? [...paragraphs, notice]
            : [...paragraphs.slice(0, 2), notice, ...paragraphs.slice(3)];
        }
      : undefined,
  );
}

export function invoiceReminderEmail(
  context: EmailContext,
  now = new Date(),
): RenderedEmail {
  return write(
    context,
    context.invoice.dueAt < now ? 'reminder_after_due' : 'reminder_before_due',
  );
}

export function paymentFailureEmail(context: EmailContext): RenderedEmail {
  const { invoiceNumber } = context.invoice;
  const { amountDue } = valuesOf(context);

  return context.locale === 'fr'
    ? build(context, `Le paiement de la facture ${invoiceNumber} a échoué`, [
        'Bonjour,',
        `Votre paiement de la facture ${invoiceNumber} n'a pas abouti. Il reste ${amountDue} à payer.`,
        'Vérifiez votre moyen de paiement, ou utilisez-en un autre.',
        'Merci.',
      ])
    : build(context, `The payment of invoice ${invoiceNumber} failed`, [
        'Hello,',
        `Your payment of invoice ${invoiceNumber} did not go through. ${amountDue} remains to be paid.`,
        'Check your payment method, or use another one.',
        'Thank you.',
      ]);
}

function write(
  context: EmailContext,
  kind: WordingKind,
  adapt = (paragraphs: string[]) => paragraphs,
): RenderedEmail {
  const { locale, wordings } = context;
  const { subject, paragraphs } = fillWording(
    wordings[kind] ?? DEFAULT_WORDINGS[locale][kind],
    valuesOf(context),
  );

  return build(context, subject, adapt(paragraphs));
}

function valuesOf({
  customerName,
  invoice,
  locale,
  sender,
}: EmailContext): WordingValues {
  const { amountDue, currency, dueAt, invoiceNumber, issuedAt } = invoice;
  const digits = minorUnitDigits(currency);
  const intlLocale = locale === 'fr' ? 'fr-FR' : 'en-GB';
  const money = (amount: number) =>
    new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount / 10 ** digits);
  const day = (date: Date) =>
    new Intl.DateTimeFormat(intlLocale, {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(date);

  return {
    customerName,
    companyName: sender,
    invoiceNumber,
    amountDue: money(remainingAmount(invoice)),
    invoiceTotal: money(amountDue),
    issueDate: day(issuedAt),
    dueDate: day(dueAt),
  };
}

function build(
  context: EmailContext,
  title: string,
  paragraphs: string[],
): RenderedEmail {
  const { locale, payUrl, sender, wordings } = context;
  const label = locale === 'fr' ? 'Voir la facture en ligne' : 'View online';

  return {
    subject: title,
    ...renderEmail({
      locale,
      sender,
      title,
      paragraphs,
      action: payUrl ? { label, url: payUrl } : undefined,
      signature: wordings.signature
        ? fillWording(wordings.signature, valuesOf(context)).paragraphs.join(
            '\n\n',
          )
        : undefined,
    }),
  };
}
