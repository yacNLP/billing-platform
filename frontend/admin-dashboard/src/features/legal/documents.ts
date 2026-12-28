import type { MessageKey } from "@/i18n/create-i18n";

/**
 * The version of the terms that a company accepts. Change it with their text,
 * here and in the API: src/terms/terms.ts.
 */
export const TERMS_VERSION = "draft-2026-12-28";

export type LegalSlug =
  "terms" | "privacy" | "data-processing" | "legal-notice";

type LegalDocument = {
  slug: LegalSlug;
  label: MessageKey;
  /** In French, the language of the contract. */
  title: string;
  sections: { title: string; paragraphs: string[] }[];
};

/**
 * Drafts, to be completed and validated by a professional before any sale. They
 * describe what the application does: keep them in step with it. What is between
 * brackets is still to be decided.
 */
export const LEGAL_DOCUMENTS: LegalDocument[] = [
  {
    slug: "terms",
    label: "Terms of service",
    title: "Conditions générales de service",
    sections: [
      {
        title: "1. Objet",
        paragraphs: [
          "Les présentes conditions régissent l'utilisation de RevenueOps, un logiciel en ligne de gestion d'abonnements et de facturation, édité par [société éditrice]. Elles s'adressent à des professionnels qui agissent pour les besoins de leur activité.",
        ],
      },
      {
        title: "2. Le service",
        paragraphs: [
          "RevenueOps permet de tenir un catalogue et un fichier de clients, de gérer des abonnements, d'émettre des factures et des avoirs, de les envoyer, de relancer et d'enregistrer les paiements.",
          "Le client reste l'émetteur de ses factures. Il vérifie leur contenu, son régime de TVA et ses mentions obligatoires, et conserve ses pièces comptables. RevenueOps ne fournit ni conseil comptable, ni conseil fiscal.",
          "La facturation électronique par une plateforme agréée n'est pas comprise à ce jour.",
        ],
      },
      {
        title: "3. Compte et propriétaire de l'espace",
        paragraphs: [
          "Chaque entreprise dispose d'un espace. Le propriétaire de l'espace gère l'abonnement à RevenueOps et peut seul fermer l'espace. Les administrateurs invitent les membres et répondent de leurs accès.",
        ],
      },
      {
        title: "4. Essai gratuit, prix et paiement",
        paragraphs: [
          "Un essai gratuit peut être proposé, sans carte bancaire. À son terme, rien n'est prélevé sans abonnement.",
          "Les prix sont indiqués hors taxes sur la page des tarifs. L'abonnement se renouvelle à chaque période jusqu'à sa résiliation, et se paie d'avance. Les paiements sont traités par Stripe.",
          "[Révision des prix, pénalités de retard, indemnité de recouvrement : à compléter.]",
        ],
      },
      {
        title: "5. Impayé et fin d'abonnement",
        paragraphs: [
          "Quatorze jours après un paiement échoué, à la fin d'un essai sans abonnement ou à la fin de l'abonnement, l'espace passe en lecture seule : rien n'est supprimé, les données restent consultables et exportables, mais plus aucune facture ni relance automatique ne part.",
          "[Durée de conservation en lecture seule, préavis avant suppression : à compléter.]",
        ],
      },
      {
        title: "6. Paiements en ligne des clients de l'entreprise",
        paragraphs: [
          "Le client qui active les paiements en ligne ouvre son propre compte chez Stripe et en accepte les conditions. Les fonds vont directement sur ce compte : RevenueOps ne les détient à aucun moment et ne prélève aucune commission.",
        ],
      },
      {
        title: "7. Données",
        paragraphs: [
          "Le client reste propriétaire de ses données et peut les exporter à tout moment. Le traitement des données personnelles pour son compte est régi par l'accord de sous-traitance.",
        ],
      },
      {
        title: "8. Disponibilité, responsabilité, droit applicable",
        paragraphs: [
          "[Niveau de service, maintenance, plafond de responsabilité, assurance, droit applicable et tribunal compétent : à rédiger par un professionnel.]",
        ],
      },
    ],
  },
  {
    slug: "privacy",
    label: "Privacy",
    title: "Politique de confidentialité",
    sections: [
      {
        title: "1. Qui est responsable",
        paragraphs: [
          "[Société éditrice, adresse, contact] est responsable du traitement des données des personnes qui utilisent RevenueOps ou visitent ce site.",
          "Pour les données que nos clients enregistrent sur leurs propres clients, l'entreprise cliente est responsable et nous sommes son sous-traitant : adressez-vous d'abord à elle.",
        ],
      },
      {
        title: "2. Les données utilisées",
        paragraphs: [
          "Compte : nom, adresse e-mail, mot de passe (conservé sous une forme qui ne permet pas de le lire), langue, rôle.",
          "Sécurité : sessions ouvertes, navigateur utilisé, journal des actions, et adresse IP le temps de limiter les abus.",
          "Abonnement à RevenueOps : offre, état du paiement. Les moyens de paiement sont saisis chez Stripe : nous ne les voyons pas.",
        ],
      },
      {
        title: "3. Pourquoi et sur quelle base",
        paragraphs: [
          "Fournir le service et le facturer : exécution du contrat. Protéger les comptes et tracer les actions sensibles : intérêt légitime. Conserver les pièces comptables : obligation légale.",
        ],
      },
      {
        title: "4. Cookies",
        paragraphs: [
          "Le site n'utilise que deux cookies, nécessaires à son fonctionnement : l'un garde la session ouverte, l'autre retient la langue. Il n'y a ni publicité, ni mesure d'audience.",
        ],
      },
      {
        title: "5. Destinataires",
        paragraphs: [
          "Notre équipe, pour ce qui est nécessaire à son travail. Le support ne lit le contenu d'un espace que si l'entreprise l'y autorise, pour une durée limitée, et chaque visite est inscrite dans son journal.",
          "Nos prestataires techniques : [hébergeur de l'application], [hébergeur de la base de données], [envoi d'e-mails], Stripe pour les paiements. [Lieux de traitement et garanties hors de l'Union européenne : à compléter.]",
        ],
      },
      {
        title: "6. Durées",
        paragraphs: [
          "[Durées de conservation des comptes, des journaux et des sauvegardes : à valider.]",
        ],
      },
      {
        title: "7. Vos droits",
        paragraphs: [
          "Vous pouvez demander l'accès à vos données, leur rectification, leur effacement, leur limitation ou leur portabilité, et vous opposer à un traitement, en écrivant à [contact]. Vous pouvez aussi saisir la CNIL.",
        ],
      },
    ],
  },
  {
    slug: "data-processing",
    label: "Data processing agreement",
    title: "Accord de sous-traitance des données personnelles",
    sections: [
      {
        title: "1. Objet",
        paragraphs: [
          "Cet accord s'applique lorsque [société éditrice] traite des données personnelles pour le compte d'une entreprise cliente, au sens de l'article 28 du RGPD.",
        ],
      },
      {
        title: "2. Description du traitement",
        paragraphs: [
          "Finalité : gérer les abonnements, factures, relances et paiements de l'entreprise cliente. Durée : celle du contrat, puis [durée].",
          "Personnes concernées : les clients de l'entreprise et leurs contacts, ses membres. Données : identité, coordonnées, adresses, numéros d'identification de l'entreprise, abonnements, factures et paiements.",
        ],
      },
      {
        title: "3. Engagements",
        paragraphs: [
          "Traiter les données sur les seules instructions de l'entreprise cliente ; garantir la confidentialité ; aider à répondre aux demandes des personnes (export et anonymisation d'un client sont dans l'application) ; signaler une violation de données dans [délai] ; rendre ou supprimer les données à la fin du contrat.",
        ],
      },
      {
        title: "4. Mesures de sécurité",
        paragraphs: [
          "Cloisonnement des entreprises vérifié à chaque requête, contrôle des droits par rôle, sessions révocables, mots de passe hachés, journal des actions, limitation des tentatives, connexions chiffrées [à confirmer avec l'hébergement retenu], sauvegardes [fréquence et essais de restauration à confirmer].",
        ],
      },
      {
        title: "5. Autres sous-traitants",
        paragraphs: [
          "[Liste, rôle et lieu de chaque prestataire, et modalités d'information en cas de changement : à compléter.]",
        ],
      },
      {
        title: "6. Audit",
        paragraphs: ["[Modalités : à compléter.]"],
      },
    ],
  },
  {
    slug: "legal-notice",
    label: "Legal notice",
    title: "Mentions légales",
    sections: [
      {
        title: "Éditeur",
        paragraphs: [
          "[Dénomination, forme juridique, capital, siège, RCS, numéro de TVA, téléphone, adresse e-mail.]",
          "Directeur de la publication : [nom].",
        ],
      },
      {
        title: "Hébergement",
        paragraphs: ["[Nom, adresse et téléphone de chaque hébergeur.]"],
      },
    ],
  },
];
