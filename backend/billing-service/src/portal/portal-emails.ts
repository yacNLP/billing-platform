import { Locale, renderEmail } from '../email/email-template';

/** `isRequested` is false when the company sends the link by itself. */
export function portalAccessEmail(
  locale: Locale,
  {
    companyName,
    days,
    isRequested,
    minutes,
    url,
  }: {
    companyName: string;
    days: number;
    isRequested: boolean;
    minutes: number;
    url: string;
  },
): { subject: string; text: string; html: string } {
  const validity = isRequested
    ? { fr: `${minutes} minutes`, en: `${minutes} minutes` }
    : { fr: `${days} jours`, en: `${days} days` };
  const text =
    locale === 'fr'
      ? {
          title: `Votre espace client ${companyName}`,
          paragraphs: [
            'Bonjour,',
            `Retrouvez vos factures, vos paiements et vos abonnements chez ${companyName} dans votre espace client.`,
            `Ce lien vous est personnel : ne le transférez pas. Il est valable ${validity.fr} et ne sert qu'une fois. Vous pourrez en demander un autre à tout moment.`,
          ],
          label: 'Ouvrir mon espace client',
          note: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.",
        }
      : {
          title: `Your ${companyName} customer area`,
          paragraphs: [
            'Hello,',
            `Find your invoices, payments and subscriptions with ${companyName} in your customer area.`,
            `This link is personal: do not forward it. It is valid for ${validity.en} and works once. You can ask for another one at any time.`,
          ],
          label: 'Open my customer area',
          note: 'If you did not ask for this, ignore this email.',
        };

  return {
    subject: text.title,
    ...renderEmail({
      locale,
      sender: companyName,
      title: text.title,
      paragraphs: text.paragraphs,
      action: { label: text.label, url },
      note: isRequested ? text.note : undefined,
    }),
  };
}
