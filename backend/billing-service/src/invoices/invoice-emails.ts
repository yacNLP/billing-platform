import type { Invoice } from '@prisma/client';
import { minorUnitDigits } from '../common/currencies';
import { Locale, renderEmail } from '../email/email-template';
import { remainingAmount } from './invoice-settlement';

type RenderedEmail = { subject: string; text: string; html: string };

type BilledInvoice = Pick<
  Invoice,
  | 'invoiceNumber'
  | 'amountDue'
  | 'amountPaid'
  | 'amountCredited'
  | 'currency'
  | 'dueAt'
>;

/** `payUrl` is where the customer can pay online, when they can. */
export function invoiceEmail(
  locale: Locale,
  sender: string,
  invoice: BilledInvoice,
  payUrl: string | null,
  autoPayMethod: string | null,
): RenderedEmail {
  const { invoiceNumber } = invoice;
  const { amount, date } = describe(locale, invoice);
  const isCharged = payUrl !== null && autoPayMethod !== null;

  return locale === 'fr'
    ? build(
        locale,
        sender,
        `Facture ${invoiceNumber}`,
        [
          'Bonjour,',
          `Vous trouverez ci-jointe la facture ${invoiceNumber} de ${sender}.`,
          ...(isCharged
            ? [
                `Comme convenu, ${amount} seront prélevés automatiquement à partir du ${date} avec votre moyen de paiement ${autoPayMethod}. Vous n'avez rien à faire.`,
              ]
            : [`Montant à régler : ${amount}, au plus tard le ${date}.`]),
          'Merci.',
        ],
        payUrl,
      )
    : build(
        locale,
        sender,
        `Invoice ${invoiceNumber}`,
        [
          'Hello,',
          `Please find invoice ${invoiceNumber} from ${sender} attached.`,
          ...(isCharged
            ? [
                `As agreed, ${amount} will be charged automatically from ${date} with your payment method ${autoPayMethod}. There is nothing to do.`,
              ]
            : [`Amount to pay: ${amount}, by ${date}.`]),
          'Thank you.',
        ],
        payUrl,
      );
}

export function paymentFailureEmail(
  locale: Locale,
  sender: string,
  invoice: BilledInvoice,
  payUrl: string | null,
): RenderedEmail {
  const { invoiceNumber } = invoice;
  const { amount } = describe(locale, invoice);

  return locale === 'fr'
    ? build(
        locale,
        sender,
        `Le paiement de la facture ${invoiceNumber} a échoué`,
        [
          'Bonjour,',
          `Votre paiement de la facture ${invoiceNumber} n'a pas abouti. Il reste ${amount} à payer.`,
          'Vérifiez votre moyen de paiement, ou utilisez-en un autre.',
          'Merci.',
        ],
        payUrl,
      )
    : build(
        locale,
        sender,
        `The payment of invoice ${invoiceNumber} failed`,
        [
          'Hello,',
          `Your payment of invoice ${invoiceNumber} did not go through. ${amount} remains to be paid.`,
          'Check your payment method, or use another one.',
          'Thank you.',
        ],
        payUrl,
      );
}

export function invoiceReminderEmail(
  locale: Locale,
  sender: string,
  invoice: BilledInvoice,
  payUrl: string | null,
  now = new Date(),
): RenderedEmail {
  const { dueAt, invoiceNumber } = invoice;
  const { amount, date } = describe(locale, invoice);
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
        payUrl,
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
        payUrl,
      );
}

function describe(
  locale: Locale,
  invoice: BilledInvoice,
): { amount: string; date: string } {
  const { currency, dueAt } = invoice;
  const digits = minorUnitDigits(currency);
  const intlLocale = locale === 'fr' ? 'fr-FR' : 'en-GB';

  return {
    amount: new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(remainingAmount(invoice) / 10 ** digits),
    date: new Intl.DateTimeFormat(intlLocale, {
      dateStyle: 'long',
      timeZone: 'UTC',
    }).format(dueAt),
  };
}

function build(
  locale: Locale,
  sender: string,
  title: string,
  paragraphs: string[],
  payUrl: string | null,
): RenderedEmail {
  const label = locale === 'fr' ? 'Voir la facture en ligne' : 'View online';

  return {
    subject: title,
    ...renderEmail({
      locale,
      sender,
      title,
      paragraphs,
      action: payUrl ? { label, url: payUrl } : undefined,
    }),
  };
}
