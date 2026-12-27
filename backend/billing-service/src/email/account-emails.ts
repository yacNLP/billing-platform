import { Role } from '@prisma/client';
import { Locale, renderEmail } from './email-template';

const PRODUCT = 'RevenueOps';

type RenderedEmail = { subject: string; text: string; html: string };

const IGNORE_NOTE: Record<Locale, string> = {
  fr: "Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.",
  en: 'If you did not ask for this, ignore this email.',
};

export function passwordResetEmail(
  locale: Locale,
  url: string,
  minutes: number,
): RenderedEmail {
  return locale === 'fr'
    ? build(locale, {
        subject: 'Réinitialisez votre mot de passe RevenueOps',
        title: 'Réinitialiser votre mot de passe',
        paragraphs: [
          `Choisissez un nouveau mot de passe avec le lien ci-dessous. Il est valable ${minutes} minutes et ne sert qu'une fois.`,
        ],
        action: { label: 'Choisir un mot de passe', url },
        note: IGNORE_NOTE.fr,
      })
    : build(locale, {
        subject: 'Reset your RevenueOps password',
        title: 'Reset your password',
        paragraphs: [
          `Choose a new password with the link below. It is valid for ${minutes} minutes and works once.`,
        ],
        action: { label: 'Choose a password', url },
        note: IGNORE_NOTE.en,
      });
}

export function emailVerificationEmail(
  locale: Locale,
  url: string,
  hours: number,
): RenderedEmail {
  return locale === 'fr'
    ? build(locale, {
        subject: 'Confirmez votre adresse email',
        title: 'Confirmer votre adresse email',
        paragraphs: [
          `Confirmez que cette adresse est bien la vôtre. Le lien est valable ${hours} heures.`,
        ],
        action: { label: 'Confirmer mon adresse', url },
        note: IGNORE_NOTE.fr,
      })
    : build(locale, {
        subject: 'Confirm your email address',
        title: 'Confirm your email address',
        paragraphs: [
          `Confirm that this address is yours. The link is valid for ${hours} hours.`,
        ],
        action: { label: 'Confirm my address', url },
        note: IGNORE_NOTE.en,
      });
}

const ROLE_LABELS: Record<Locale, Record<Role, string>> = {
  fr: {
    ADMIN: 'administrateur',
    BILLING: 'facturation',
    ACCOUNTANT: 'comptable',
    SUPPORT: 'support client',
    USER: 'lecture seule',
  },
  en: {
    ADMIN: 'administrator',
    BILLING: 'billing',
    ACCOUNTANT: 'accountant',
    SUPPORT: 'customer support',
    USER: 'read-only',
  },
};

export function invitationEmail(
  locale: Locale,
  {
    companyName,
    role,
    url,
    days,
  }: { companyName: string; role: Role; url: string; days: number },
): RenderedEmail {
  return locale === 'fr'
    ? build(locale, {
        subject: `${companyName} vous invite sur RevenueOps`,
        title: `Rejoindre ${companyName}`,
        paragraphs: [
          `Vous êtes invité à rejoindre l'espace de ${companyName} sur RevenueOps, avec le rôle « ${ROLE_LABELS.fr[role]} ».`,
          `L'invitation est valable ${days} jours.`,
        ],
        action: { label: "Accepter l'invitation", url },
        note: 'Si vous ne connaissez pas cette entreprise, ignorez cet email.',
      })
    : build(locale, {
        subject: `${companyName} invites you to RevenueOps`,
        title: `Join ${companyName}`,
        paragraphs: [
          `You are invited to join the workspace of ${companyName} on RevenueOps, with the role "${ROLE_LABELS.en[role]}".`,
          `The invitation is valid for ${days} days.`,
        ],
        action: { label: 'Accept the invitation', url },
        note: 'If you do not know this company, ignore this email.',
      });
}

const SECURITY_NOTICES = {
  fr: {
    password: 'Le mot de passe de votre compte RevenueOps a été modifié.',
    email:
      "L'adresse email de votre compte RevenueOps a été modifiée. Cette adresse ne permet plus de se connecter.",
    twoFactorOn:
      'La double authentification est maintenant active sur votre compte RevenueOps.',
    twoFactorOff:
      'La double authentification a été désactivée sur votre compte RevenueOps.',
    recoveryCode:
      'Un code de secours a servi à vous identifier sur RevenueOps. Il ne fonctionne plus.',
    wrongCodes:
      'Quelqu’un a donné votre mot de passe RevenueOps, puis plusieurs codes incorrects. La connexion est bloquée pendant 15 minutes.',
  },
  en: {
    password: 'The password of your RevenueOps account was changed.',
    email:
      'The email address of your RevenueOps account was changed. This address no longer signs in.',
    twoFactorOn:
      'Two-factor authentication is now on for your RevenueOps account.',
    twoFactorOff:
      'Two-factor authentication was turned off for your RevenueOps account.',
    recoveryCode:
      'A recovery code was used to identify you on RevenueOps. It no longer works.',
    wrongCodes:
      'Somebody gave your RevenueOps password, then several wrong codes. Signing in is blocked for 15 minutes.',
  },
};

export type SecurityNotice = keyof (typeof SECURITY_NOTICES)['en'];

/** Warns the owner of the account, who may not be the author of the change. */
export function securityNoticeEmail(
  locale: Locale,
  notice: SecurityNotice,
): RenderedEmail {
  return locale === 'fr'
    ? build(locale, {
        subject: 'Sécurité de votre compte RevenueOps',
        title: 'Sécurité de votre compte',
        paragraphs: [
          SECURITY_NOTICES.fr[notice],
          "Si ce n'est pas vous, changez votre mot de passe et prévenez immédiatement un administrateur de votre espace.",
        ],
      })
    : build(locale, {
        subject: 'Security of your RevenueOps account',
        title: 'Security of your account',
        paragraphs: [
          SECURITY_NOTICES.en[notice],
          'If this was not you, change your password and warn an administrator of your workspace at once.',
        ],
      });
}

/** For the admins: the detail stays in the application. */
export function jobFailureEmail(locale: Locale, url: string): RenderedEmail {
  return locale === 'fr'
    ? build(locale, {
        subject: 'Un traitement automatique a échoué',
        title: 'Un traitement automatique a échoué',
        paragraphs: [
          'Une partie de la facturation automatique ne s’est pas terminée. Rien n’a été facturé deux fois.',
          'Consultez le journal, puis relancez le traitement concerné.',
        ],
        action: { label: 'Voir le journal', url },
      })
    : build(locale, {
        subject: 'A scheduled job failed',
        title: 'A scheduled job failed',
        paragraphs: [
          'Part of the automatic billing did not finish. Nothing was billed twice.',
          'Look at the journal, then run the job again.',
        ],
        action: { label: 'Open the journal', url },
      });
}

/** To the owner, a few days before. */
export function trialEndingEmail(
  locale: Locale,
  trialEndsAt: Date,
  url: string,
): RenderedEmail {
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'long',
    timeZone: 'Europe/Paris',
  }).format(trialEndsAt);

  return locale === 'fr'
    ? build(locale, {
        subject: `Votre essai de RevenueOps se termine le ${date}`,
        title: 'Votre essai se termine bientôt',
        paragraphs: [
          `Votre essai gratuit se termine le ${date}. Choisissez une offre pour continuer à facturer.`,
          "Sans offre, votre espace passera en lecture seule : rien n'est supprimé, et vous pourrez toujours exporter vos données.",
        ],
        action: { label: 'Choisir une offre', url },
      })
    : build(locale, {
        subject: `Your RevenueOps trial ends on ${date}`,
        title: 'Your trial ends soon',
        paragraphs: [
          `Your free trial ends on ${date}. Choose an offer to go on billing.`,
          'Without an offer, your workspace becomes read-only: nothing is deleted, and you can still export your data.',
        ],
        action: { label: 'Choose an offer', url },
      });
}

/** To the previous owner, who may not be the author of the change. */
export function ownershipEmail(
  locale: Locale,
  nextOwner: string,
): RenderedEmail {
  return locale === 'fr'
    ? build(locale, {
        subject: 'Votre espace RevenueOps a changé de propriétaire',
        title: 'Un nouveau propriétaire',
        paragraphs: [
          `${nextOwner} est maintenant propriétaire de votre espace, à votre place. Vous restez administrateur.`,
          "Si ce n'est pas vous, prévenez-nous immédiatement.",
        ],
      })
    : build(locale, {
        subject: 'Your RevenueOps workspace has a new owner',
        title: 'A new owner',
        paragraphs: [
          `${nextOwner} now owns your workspace, in your place. You are still an admin.`,
          'If this was not you, tell us at once.',
        ],
      });
}

function build(
  locale: Locale,
  {
    subject,
    ...template
  }: { subject: string } & Omit<
    Parameters<typeof renderEmail>[0],
    'locale' | 'sender'
  >,
): RenderedEmail {
  return {
    subject,
    ...renderEmail({ ...template, locale, sender: PRODUCT }),
  };
}
