import type { Invoice } from '@prisma/client';
import { minorUnitDigits } from '../common/currencies';
import { Locale, renderEmail } from '../email/email-template';
import { remainingAmount } from './invoice-settlement';

type RenderedEmail = { subject: string; text: string; html: string };

export function invoiceEmail(
  locale: Locale,
  sender: string,
  invoiceNumber: string,
): RenderedEmail {
  return locale === 'fr'
    ? build(locale, sender, `Facture ${invoiceNumber}`, [
        'Bonjour,',
        `Vous trouverez ci-jointe la facture ${invoiceNumber} de ${sender}.`,
        'Merci.',
      ])
    : build(locale, sender, `Invoice ${invoiceNumber}`, [
        'Hello,',
        `Please find invoice ${invoiceNumber} from ${sender} attached.`,
        'Thank you.',
      ]);
}

export function invoiceReminderEmail(
  locale: Locale,
  sender: string,
  invoice: Pick<
    Invoice,
    | 'invoiceNumber'
    | 'amountDue'
    | 'amountPaid'
    | 'amountCredited'
    | 'currency'
    | 'dueAt'
  >,
  now = new Date(),
): RenderedEmail {
  const { currency, dueAt, invoiceNumber } = invoice;
  const digits = minorUnitDigits(currency);
  const intlLocale = locale === 'fr' ? 'fr-FR' : 'en-GB';
  const amount = new Intl.NumberFormat(intlLocale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(remainingAmount(invoice) / 10 ** digits);
  const date = new Intl.DateTimeFormat(intlLocale, {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(dueAt);
  const isLate = dueAt < now;

  return locale === 'fr'
    ? build(
        locale,
        sender,
        isLate
          ? `Rappel : facture ${invoiceNumber} en attente de règlement`
          : `Facture ${invoiceNumber} à régler le ${date}`,
        [
          'Bonjour,',
          isLate
            ? `Sauf erreur de notre part, la facture ${invoiceNumber}, échue le ${date}, n'est pas entièrement réglée. Il reste ${amount} à payer.`
            : `La facture ${invoiceNumber} arrive à échéance le ${date}. Il reste ${amount} à payer.`,
          'Vous la trouverez en pièce jointe. Si votre règlement est en cours, ne tenez pas compte de ce message.',
          'Merci.',
        ],
      )
    : build(
        locale,
        sender,
        isLate
          ? `Reminder: invoice ${invoiceNumber} is awaiting payment`
          : `Invoice ${invoiceNumber} is due on ${date}`,
        [
          'Hello,',
          isLate
            ? `Unless we are mistaken, invoice ${invoiceNumber}, due on ${date}, is not fully paid. ${amount} remains to be paid.`
            : `Invoice ${invoiceNumber} is due on ${date}. ${amount} remains to be paid.`,
          'You will find it attached. If your payment is on its way, please ignore this message.',
          'Thank you.',
        ],
      );
}

function build(
  locale: Locale,
  sender: string,
  title: string,
  paragraphs: string[],
): RenderedEmail {
  return {
    subject: title,
    ...renderEmail({ locale, sender, title, paragraphs }),
  };
}
