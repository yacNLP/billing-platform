/**
 * The French of what the API answers in English. A message that is not here is
 * shown in English: a test reads the sources of the API to find those.
 */
const messages: Record<string, string> = {
  'The prefix has 1 to 15 characters: capital letters, digits, "-" or "/", with at least one letter':
    "Le préfixe a de 1 à 15 caractères\u00a0: majuscules, chiffres, «\u00a0-\u00a0» ou «\u00a0/\u00a0», avec au moins une lettre",
  "The prefix cannot end with a digit: it would be mistaken for the number":
    "Le préfixe ne peut pas finir par un chiffre\u00a0: on le confondrait avec le numéro",
  "Do not write the year in the prefix: choose the option that adds it, which follows the year of each invoice":
    "N'écrivez pas l'année dans le préfixe\u00a0: choisissez l'option qui l'ajoute et suit l'année de chaque facture",
  "This prefix is reserved for the sample data":
    "Ce préfixe est réservé aux données d'exemple",
  "The first number has more digits than the format":
    "Le premier numéro a plus de chiffres que le format",
  "This prefix is already used by your invoices or credit notes, or too close to one of them: choose another one":
    "Ce préfixe est déjà utilisé par vos factures ou vos avoirs, ou trop proche de l'un d'eux\u00a0: choisissez-en un autre",
  "The numbering already changed this year: the next change is possible next year":
    "La numérotation a déjà changé cette année\u00a0: le prochain changement sera possible l'année prochaine",
  "Say why the numbering changes: it is kept with the history":
    "Indiquez pourquoi la numérotation change\u00a0: le motif est conservé dans l'historique",
  "Your invoices are blocked: the settings are incomplete":
    "Vos factures sont bloquées\u00a0: les paramètres sont incomplets",
  "Complete them: the next run of the automatic tasks bills what waited":
    "Complétez-les\u00a0: les prochaines tâches automatiques factureront ce qui attendait",
  "Your role does not allow it": "Votre rôle ne le permet pas",
  "The code is not correct": "Le code est incorrect",
  "Sign in again": "Reconnectez-vous",
  "Too many wrong codes. Try again in 15 minutes.":
    "Trop de codes incorrects. Réessayez dans 15 minutes.",
  "Two-factor authentication is already on":
    "La double authentification est déjà active",
  "Start the two-factor authentication again":
    "Recommencez l'activation de la double authentification",
  "Turn on two-factor authentication in your account first":
    "Activez d'abord la double authentification dans votre compte",
  "Turn on two-factor authentication for your own account first":
    "Activez d'abord la double authentification sur votre propre compte",
  "This invitation is for another email address":
    "Cette invitation est pour une autre adresse e-mail",
  "You are already in this workspace": "Vous faites déjà partie de cet espace",
  "You are not a member of any workspace":
    "Vous ne faites partie d'aucun espace",
  "Sign in to accept this invitation":
    "Connectez-vous pour accepter cette invitation",
  "This person is already in the team":
    "Cette personne fait déjà partie de l'équipe",
  "This page is already being opened":
    "Cette page est déjà en cours d'ouverture",
  "This customer area does not exist": "Cet espace client n'existe pas",
  "This link has expired or was already used":
    "Ce lien a expiré ou a déjà servi",
  "Contact the company to end this subscription":
    "Contactez l'entreprise pour résilier cet abonnement",
  "Only the company can change this cancellation":
    "Seule l'entreprise peut modifier cette résiliation",
  "Open the customer portal first": "Ouvrez d'abord l'espace client",
  "This customer just received a link. Wait before sending another one.":
    "Ce client vient de recevoir un lien. Attendez avant d'en envoyer un autre.",
  "Contact the customer before the last period ends":
    "Contacter le client avant la fin de la dernière période",
  "The discount must be lower than the price of the line":
    "La remise doit être inférieure au prix de la ligne",
  "No change is waiting on this subscription":
    "Aucun changement n'est en attente sur cet abonnement",
  "The new plan must belong to the same product":
    "La nouvelle offre doit appartenir au même produit",
  "The subscription already has this plan, this price and this quantity":
    "L'abonnement a déjà cette offre, ce prix et cette quantité",
  "A plan with another billing interval can only start at the next period":
    "Une offre avec une autre période de facturation ne peut commencer qu'à la prochaine période",
  "The current period is not billed: generate the due invoices first":
    "La période en cours n'est pas facturée\u00a0: générez d'abord les factures dues",
  "The current period is over: run the renewals first":
    "La période en cours est terminée\u00a0: lancez d'abord les renouvellements",
  "This subscription is set not to renew: it has no next period":
    "Cet abonnement ne sera pas renouvelé\u00a0: il n'a pas de prochaine période",
  "This subscription has no discount on its next periods":
    "Cet abonnement n'a pas de remise sur ses prochaines périodes",
  "The price of a period is too large": "Le prix d'une période est trop élevé",
  "The discount must be lower than the price of a period":
    "La remise doit être inférieure au prix d'une période",
  "Send either a rate or an amount": "Indiquez soit un taux, soit un montant",
  "Electronic invoicing is not available":
    "La facturation électronique n'est pas disponible",
  "Add the SIREN of the company to its settings first":
    "Ajoutez d'abord le SIREN de l'entreprise dans les paramètres",
  "The electronic address must start with the SIREN of the company":
    "L'adresse électronique doit commencer par le SIREN de l'entreprise",
  "clientSecret is required": "Le secret API est nécessaire",
  "The e-invoicing platform does not answer. Try again later.":
    "La plateforme de facturation électronique ne répond pas. Réessayez plus tard.",
  "The e-invoicing platform refused these credentials":
    "La plateforme de facturation électronique a refusé ces identifiants",
  "The platform already has this document": "La plateforme a déjà ce document",
  "The invoice was refused or rejected: its credit note stays in the company":
    "La facture a été refusée ou rejetée\u00a0: son avoir reste interne à l'entreprise",
  "The platform must have the invoice before its credit note":
    "La plateforme doit avoir la facture avant son avoir",
  "This document lacks information that an electronic invoice needs":
    "Il manque à ce document des informations nécessaires à une facture électronique",
  "Connect the company to the e-invoicing platform first":
    "Connectez d'abord l'entreprise à la plateforme de facturation électronique",
  "Electronic invoice refused": "Facture électronique refusée",
  "Credit it in full, then issue a new one":
    "Créez un avoir total, puis émettez une nouvelle facture",
  "The customer has a question on an electronic invoice":
    "Le client a une question sur une facture électronique",
  "Read the reason, then answer the customer":
    "Lisez le motif, puis répondez au client",
  "Electronic invoice not accepted by the platform":
    "Facture électronique non acceptée par la plateforme",
  "Read the reason, then send it again": "Lisez le motif, puis renvoyez",
  "Payment not accepted by the platform":
    "Encaissement non accepté par la plateforme",
  "Electronic invoice that cannot be sent":
    "Facture électronique impossible à envoyer",
  "Complete the settings or the customer, credit it, then issue a new one":
    "Complétez les paramètres ou le client, créez un avoir, puis émettez une nouvelle facture",
  "Only the owner of the workspace can do it":
    "Seul le propriétaire de l'espace peut le faire",
  "The support can only read this workspace":
    "Le support peut seulement lire cet espace",
  "The support cannot read this": "Le support ne peut pas lire ceci",
  "The trial must end in the future, within a year":
    "L'essai doit se terminer dans le futur, d'ici un an",
  "This company did not give access to the support":
    "Cette entreprise n'a pas donné accès au support",
  "This workspace already has a subscription: change it instead":
    "Cet espace a déjà un abonnement\u00a0: modifiez-le plutôt",
  "This workspace pays with Stripe: change its subscription there":
    "Cet espace paie par Stripe\u00a0: modifiez son abonnement là-bas",
  "Companies pay for this offer: create another one for a new price":
    "Des entreprises paient cette offre\u00a0: créez-en une autre pour un nouveau prix",
  "The Stripe price must be active, fixed, and monthly or yearly":
    "Le prix Stripe doit être actif, fixe, et mensuel ou annuel",
  "This workspace is read-only until its subscription is paid":
    "Cet espace est en lecture seule tant que son abonnement n'est pas payé",
  "This person owns the workspace: transfer the ownership first":
    "Cette personne est propriétaire de l'espace\u00a0: transférez d'abord la propriété",
  "The owner must be an admin": "Le propriétaire doit être administrateur",
  "This offer is not available any more": "Cette offre n'est plus disponible",
  "This workspace has no subscription": "Cet espace n'a pas d'abonnement",
  "This workspace is not closed": "Cet espace n'est pas fermé",
  "You are not in the workspace of a company":
    "Vous n'êtes pas dans l'espace d'une entreprise",
  "The period ends before it starts":
    "La période se termine avant de commencer",
  "The period cannot end in the future":
    "La période ne peut pas se terminer dans le futur",
  "There is nothing to export in this period":
    "Il n'y a rien à exporter sur cette période",
  "An accounting export covers a year at most":
    "Un export comptable couvre un an au plus",
  "A CSV file is required": "Un fichier CSV est nécessaire",
  "A confirmed period could not be billed":
    "Une période confirmée n'a pas pu être facturée",
  "A failed payment cannot exceed what remains due":
    "Un paiement échoué ne peut pas dépasser le reste à payer",
  "A later invoice overlaps the cycle that would start at this date. Void it first.":
    "Une facture plus récente chevauche le cycle qui commencerait à cette date. Annulez-la d'abord.",
  "A line cannot be credited beyond what is left of it":
    "Un avoir ne peut pas dépasser ce qu'il reste d'une ligne",
  "A line does not belong to the invoice":
    "Une ligne n'appartient pas à la facture",
  "A line is credited twice": "Une ligne figure deux fois dans l'avoir",
  "A numeric value is out of range": "Un nombre est trop grand",
  "A refund cannot exceed what is left of the payment":
    "Un remboursement ne peut pas dépasser ce qu'il reste du paiement",
  "A suspended subscription can only be canceled immediately":
    "Un abonnement suspendu ne peut être résilié qu'immédiatement",
  "A valid VAT number is needed to bill the VAT, like FR40303265045":
    "Un numéro de TVA valide, comme FR40303265045, est nécessaire pour facturer la TVA",
  "A void invoice already exists for exactly this period. Confirm the resumption at another date.":
    "Une facture annulée existe déjà pour cette même période. Confirmez la reprise à une autre date.",
  "An email needs a subject and a text":
    "Un e-mail a besoin d'un objet et d'un texte",
  "The subject must be on one line": "L'objet doit tenir sur une ligne",
  "A variable is not closed: write it between {{ and }}":
    "Une valeur n'est pas fermée\u00a0: écrivez-la entre {{ et }}",
  "The text has invisible characters":
    "Le texte contient des caractères invisibles",
  "Links are not allowed: the email adds the one of the invoice itself":
    "Les liens ne sont pas autorisés\u00a0: l'e-mail ajoute lui-même celui de la facture",
  "An email was just sent. Wait a minute before asking for another one.":
    "Un e-mail vient de partir. Attendez une minute avant d'en demander un autre.",
  "An ended subscription cannot be kept":
    "Un abonnement terminé ne peut pas être conservé",
  "An ended subscription cannot be renewed. Create a new one.":
    "Un abonnement terminé ne se renouvelle pas. Créez-en un nouveau.",
  "An invoice cannot be credited beyond its total":
    "Les avoirs ne peuvent pas dépasser le total de la facture",
  "An invoice cannot be dated in the future":
    "Une facture ne peut pas être datée dans le futur",
  "Read and accept the current terms of service first":
    "Lisez et acceptez d'abord les conditions générales en vigueur",
  "The service ends before it starts":
    "La prestation se termine avant d'avoir commencé",
  "The due date is before the issue date":
    "L'échéance est antérieure à la date d'émission",
  "This draft changed in the meantime: open it again":
    "Ce brouillon a changé entre-temps\u00a0: ouvrez-le à nouveau",
  "An invoice needs at least one line":
    "Une facture a besoin d'au moins une ligne",
  "An invoice with a recorded payment cannot be voided":
    "Une facture qui a un paiement ne peut pas être annulée",
  "At least one admin is required": "Il faut au moins un administrateur",
  "Cannot create a payment for a void invoice":
    "Une facture annulée ne peut pas recevoir de paiement",
  "Cannot create a payment for an already paid invoice":
    "Cette facture est déjà payée",
  "The company does not bill the VAT: no line can have a rate":
    "L'entreprise ne facture pas la TVA\u00a0: aucune ligne ne peut avoir de taux",
  "Choose a picture to send": "Choisissez une image à envoyer",
  "The logo must be a PNG or JPEG picture":
    "Le logo doit être une image PNG ou JPEG",
  "This picture is damaged or incomplete":
    "Cette image est endommagée ou incomplète",
  "Save this PNG with 8 bits per channel and without interlacing, or as a JPEG":
    "Enregistrez ce PNG avec 8 bits par canal et sans entrelacement, ou en JPEG",
  "Save this JPEG in RGB or in gray, with 8 bits per channel":
    "Enregistrez ce JPEG en RVB ou en gris, avec 8 bits par canal",
  "This picture is stored on its side: save it upright, then send it again":
    "Cette image est enregistrée couchée\u00a0: redressez-la, enregistrez-la, puis renvoyez-la",
  "File too large": "Ce fichier est trop lourd",
  "The company has no logo": "L'entreprise n'a pas de logo",
  "This color cannot be read on white paper: choose a darker one":
    "Cette couleur est illisible sur du papier blanc\u00a0: choisissez-en une plus foncée",
  "accentColor must be like #1d4ed8":
    "La couleur doit être de la forme #1d4ed8",
  "Choose the lines to credit instead of an amount":
    "Choisissez les lignes de l'avoir plutôt qu'un montant",
  "Code already exists": "Ce code existe déjà",
  "Customer already has a live subscription to this product":
    "Le client a déjà un abonnement en cours à ce produit",
  "Customer already has an active subscription to this product":
    "Le client a déjà un abonnement actif à ce produit",
  "Customer cannot be deleted because it has subscriptions or invoices":
    "Ce client a des abonnements ou des factures : il ne peut pas être supprimé",
  "Customer has a past due or suspended subscription to this product. Confirm its replacement first.":
    "Le client a un abonnement impayé ou suspendu à ce produit. Confirmez d'abord son remplacement.",
  "Email already exists": "Cet e-mail existe déjà",
  "Email already registered": "Cet e-mail a déjà un compte",
  "Email given up": "L'envoi de l'e-mail a été abandonné",
  "End the subscriptions of the customer first":
    "Mettez d'abord fin aux abonnements du client",
  "Handle the invoices issued during the suspension before confirming the resumption":
    "Traitez les factures émises pendant la suspension avant de confirmer la reprise",
  "Invalid billing period": "Période de facturation invalide",
  "Invalid credentials": "E-mail ou mot de passe incorrect",
  "Invalid customerId": "Client invalide",
  "Invalid customerId or planId": "Client ou offre invalide",
  "Invalid link": "Lien invalide",
  "Invalid or expired invitation": "Invitation invalide ou expirée",
  "Invalid or inactive planId": "Offre invalide ou inactive",
  "Invalid or inactive productId": "Produit invalide ou inactif",
  "Invalid paymentId": "Paiement invalide",
  "Invalid periodStart, periodEnd, dueAt, or issuedAt": "Dates invalides",
  "Invalid startDate": "Date de début invalide",
  "Invalid subscriptionId": "Abonnement invalide",
  "Invoice period overlaps an existing invoice for this subscription":
    "La période chevauche une facture existante de cet abonnement",
  "Only a change that already took effect can be confirmed":
    "Seul un changement qui a déjà eu lieu peut être confirmé",
  "Only a paid invoice can be refunded or credited outside RevenueOps":
    "Seule une facture payée peut être remboursée ou créditée hors de RevenueOps",
  "Only a successful payment that is not canceled yet can be canceled":
    "Seul un paiement réussi et pas encore annulé peut être annulé",
  "Only an unpaid invoice can be voided":
    "Seule une facture impayée peut être annulée",
  "Only issued invoices can be marked as overdue":
    "Seule une facture émise peut être marquée en retard",
  "Only issued invoices can be voided":
    "Seule une facture émise peut être annulée",
  "Only issued or overdue invoices can be marked as paid":
    "Seule une facture émise ou en retard peut être marquée payée",
  "Only past-due invoices can be marked as overdue":
    "L'échéance de cette facture n'est pas encore passée",
  "Payment currency must match invoice currency":
    "Le paiement doit être dans la devise de la facture",
  "Plan not found": "Offre introuvable",
  "Product cannot be deleted because it has associated plans":
    "Ce produit a des offres : il ne peut pas être supprimé",
  "Product name already exists": "Un produit porte déjà ce nom",
  "Product not found": "Produit introuvable",
  "Resource already exists": "Cet élément existe déjà",
  "Resource is referenced by other data":
    "D'autres données utilisent cet élément",
  "Resource not found": "Élément introuvable",
  "Sample data can only be loaded into an empty workspace":
    "Les données d'exemple ne se chargent que dans un espace vide",
  "Send either lines or amountDue": "Indiquez des lignes ou un montant",
  "Send lines instead of amountDue, to compute the VAT":
    "Indiquez des lignes plutôt qu'un montant, pour calculer la TVA",
  "Settle the invoices of the customer first, and give back what they paid in excess":
    "Réglez d'abord les factures du client, et rendez ce qu'il a payé en trop",
  "Subscription was updated by another operation. Reload it and try again.":
    "L'abonnement vient d'être modifié. Rechargez-le et réessayez.",
  "The balance of the invoice changed. Reload it and try again.":
    "Le solde de la facture vient de changer. Rechargez-la et réessayez.",
  "The consequences changed since the preview. Review them again before confirming.":
    "Les conséquences ont changé depuis l'aperçu. Vérifiez-les à nouveau avant de confirmer.",
  "The currency cannot change while the workspace has plans in another one":
    "La devise ne peut pas changer tant que des offres en utilisent une autre",
  "The current password is not correct": "Le mot de passe actuel est incorrect",
  "The email does not match the customer to anonymize":
    "Cet e-mail n'est pas celui du client à anonymiser",
  "The file is empty": "Le fichier est vide",
  "The last period of this subscription is over. Create a new one.":
    "La dernière période de cet abonnement est terminée. Créez-en un nouveau.",
  "The name does not match the workspace to close":
    "Ce nom n'est pas celui de l'espace à fermer",
  "The resumption cannot be earlier than the suspension":
    "La reprise ne peut pas précéder la suspension",
  "The reverse charge needs the VAT number of another EU country":
    "L'autoliquidation demande le numéro de TVA d'un autre pays de l'UE",
  "The service was suspended when this period starts, so it cannot be billed":
    "Le service était suspendu au début de cette période : elle ne peut pas être facturée",
  "The suspension cannot start before the end of the previous one":
    "La suspension ne peut pas commencer avant la fin de la précédente",
  "The suspension cannot start before the subscription":
    "La suspension ne peut pas commencer avant l'abonnement",
  "The total of the invoice is too large":
    "Le total de la facture est trop élevé",
  "This customer was anonymized": "Ce client a été anonymisé",
  "This invitation was just sent. Wait a minute before sending it again.":
    "Cette invitation vient de partir. Attendez une minute avant de la renvoyer.",
  "This invoice has no lines": "Cette facture n'a pas de lignes",
  "This invoice has no regularization waiting for a decision":
    "Cette facture n'a pas de régularisation en attente",
  "This invoice has no such refund, it was made online, or it is already canceled":
    "Ce remboursement n'existe pas, a été fait en ligne, ou est déjà annulé",
  "This invoice is already credited in full":
    "Cette facture a déjà un avoir total",
  "This invoice is void": "Cette facture est annulée",
  "This is already your email address": "C'est déjà votre adresse e-mail",
  "This money was already given back: cancel the refund first":
    "Cet argent a déjà été rendu : annulez d'abord le remboursement",
  "This person is already invited": "Cette personne est déjà invitée",
  "This subscription was replaced by a newer one. Cancel it or keep it first.":
    "Un abonnement plus récent a remplacé celui-ci. Résiliez-le ou conservez-le d'abord.",
  "This subscription was set not to renew and ended before this date":
    "Cet abonnement, sans renouvellement, était terminé avant cette date",
  "This workspace is closed": "Cet espace est fermé",
  "Too many periods are not billed yet. Run the billing catch-up first.":
    "Trop de périodes ne sont pas encore facturées. Lancez d'abord le rattrapage.",
  "Two columns have the same meaning": "Deux colonnes ont le même sens",
  "Unable to send email": "Impossible d'envoyer l'e-mail",
  "Verify your email address first": "Vérifiez d'abord votre adresse e-mail",
  "You cannot delete yourself": "Vous ne pouvez pas vous supprimer",
  "dueAt must be greater than or equal to issuedAt":
    "L'échéance ne peut pas précéder l'émission",
  "periodEnd must be after periodStart":
    "La fin de la période doit suivre son début",
  "code must be UPPER_SNAKE_CASE like PRO_MONTHLY":
    "Le code s'écrit en majuscules, comme PRO_MONTHLY",
  "ThrottlerException: Too Many Requests":
    "Trop de tentatives. Réessayez dans une minute.",
  "Internal server error": "Une erreur est survenue. Réessayez plus tard.",
  "Forbidden resource": "Vous n'avez pas le droit de faire cela",
  // The steps of the onboarding.
  "Complete billing settings": "Compléter les paramètres de facturation",
  "Create your first customer": "Créer votre premier client",
  "Create your first product": "Créer votre premier produit",
  "Create your first plan": "Créer votre première offre",
  "Create your first subscription": "Créer votre premier abonnement",
  "Create your first invoice": "Créer votre première facture",
  // The action center.
  "Review invoice and collect payment":
    "Vérifier la facture et obtenir le paiement",
  "Cancel it, or keep it if it still runs":
    "Le résilier, ou le conserver s'il est toujours en service",
  "Suspend the service, then confirm the effective date here":
    "Suspendre le service, puis confirmer la date ici",
  "Review subscription billing status": "Vérifier la facturation",
  "Void it, keep it due, or record its refund":
    "L'annuler, la conserver, ou indiquer son remboursement",
  "Resume the service, then confirm the effective date here":
    "Rétablir le service, puis confirmer la date ici",
  "Give the money back, then record the refund":
    "Rendre l'argent, puis enregistrer le remboursement",
  "Review the renewal preview in Automatic tasks, then confirm the catch-up":
    "Vérifier la simulation dans « Tâches automatiques », puis confirmer le rattrapage",
  "The job stopped before the end.": "Le traitement s'est arrêté avant la fin.",
  "Run the job again in Automatic tasks":
    "Le relancer dans « Tâches automatiques »",
  "Review failed payment and follow up with customer":
    "Vérifier le paiement et contacter le client",
  "Online payments are not available":
    "Les paiements en ligne ne sont pas disponibles",
  "Stripe refused this operation": "Stripe a refusé cette opération",
  "Stripe does not answer. Try again later.":
    "Stripe ne répond pas. Réessayez plus tard.",
  "This company is connected to the other mode of Stripe":
    "Cette entreprise est connectée à l'autre mode de Stripe",
  "A payment made online cannot be canceled: refund it":
    "Un paiement fait en ligne ne s'annule pas : remboursez-le",
  "This invoice cannot be paid online":
    "Cette facture ne peut pas être payée en ligne",
  "Nothing remains to pay on this invoice":
    "Il ne reste rien à payer sur cette facture",
  "A payment of this invoice is in progress":
    "Un paiement de cette facture est en cours",
  "Only a payment made online can be refunded online":
    "Seul un paiement fait en ligne peut être remboursé en ligne",
  "This link is not valid any more": "Ce lien n'est plus valable",
  "This event is not done": "Cet événement n'est pas traité",
  "Invalid signature": "Signature incorrecte",
  "Answer in Stripe with your evidence":
    "Répondez dans Stripe avec vos justificatifs",
};

/** $1 and $2 are the parts that vary. */
const patterns: [RegExp, string][] = [
  [/^Unknown variable: (.+)$/, "Valeur inconnue\u00a0: $1"],
  [
    /^The signature has (\d+) characters at most$/,
    "La signature a $1 caractères au plus",
  ],
  [
    /^Issue or delete drafts first: a company keeps at most (\d+)$/,
    "Émettez ou supprimez d'abord des brouillons\u00a0: une entreprise en garde au plus $1",
  ],
  [
    /^Draft with id=(\d+) not found$/,
    "Le brouillon n°\u00a0$1 est introuvable",
  ],
  [
    /^Each side of the logo must have between (\d+) and (\d+) pixels$/,
    "Chaque côté du logo doit avoir entre $1 et $2 pixels",
  ],
  [
    /^The numbers follow the dates: this document cannot be older than the last one, nor than the year (.+) of the numbering$/,
    "Les numéros suivent les dates\u00a0: ce document ne peut pas être antérieur au dernier émis, ni à l'année $1 de la numérotation",
  ],
  [
    /^(.+) canceled subscription #(\d+)$/,
    "$1 a résilié l'abonnement n°\u00a0$2",
  ],
  [
    /^The customer asked on the portal to end subscription #(\d+) on ([\d-]+)\.$/,
    "Le client a demandé depuis son espace la fin de l'abonnement n°\u00a0$1 le $2.",
  ],
  [
    /^A report covers (\d+) months at most$/,
    "Une analyse couvre $1 mois au plus",
  ],
  [
    /^Accounting export with id=(\d+) not found$/,
    "Export comptable n°\u00a0$1 introuvable",
  ],
  [
    /^(\w+) must have (\d+) to (\d+) letters or digits$/,
    "« $1 » doit avoir de $2 à $3 lettres ou chiffres",
  ],
  [
    /^(\w+) must be a (month|day) such as ([\d-]+)$/,
    "« $1 » doit être une date comme $3",
  ],
  [
    /^A subscription with status (\w+) cannot be changed$/,
    "Cet abonnement ne peut pas être modifié (état\u00a0: $1)",
  ],
  [
    /^The invoices of this subscription are in (\w+)$/,
    "Les factures de cet abonnement sont en $1",
  ],
  [
    /^Invoice (.+) covers an unusual period: choose the next period, or correct it by hand$/,
    "La facture $1 couvre une période inhabituelle\u00a0: choisissez la prochaine période, ou corrigez-la à la main",
  ],
  [/^Electronic document (.+)$/, "Document $1"],
  [
    /^(\w+) must start with a SIREN of 9 digits$/,
    "« $1 » doit commencer par un SIREN de 9 chiffres",
  ],
  [
    /^Your offer includes (\d+) customers at most$/,
    "Votre offre comprend $1 clients au maximum",
  ],
  [
    /^Your offer includes (\d+) members at most$/,
    "Votre offre comprend $1 membres au maximum",
  ],
  [/^Offer with id=(\d+) not found$/, "Offre n°\u00a0$1 introuvable"],
  [/^Workspace with id=(\d+) not found$/, "Espace n°\u00a0$1 introuvable"],
  [
    /^A file can have (\d+) customers at most$/,
    "Un fichier contient $1 clients au plus",
  ],
  [
    /^A subscription with status (\w+) cannot be resumed$/,
    "Cet abonnement ne peut pas reprendre (état : $1)",
  ],
  [
    /^A subscription with status (\w+) cannot be suspended$/,
    "Cet abonnement ne peut pas être suspendu (état : $1)",
  ],
  [
    /^A workspace can be exported (\d+) times in 24 hours$/,
    "Un espace s'exporte $1 fois par 24 heures au plus",
  ],
  [
    /^A workspace can have (\d+) pending invitations at most$/,
    "Un espace a $1 invitations en attente au plus",
  ],
  [/^Credit note with id=(\d+) not found$/, "Avoir n° $1 introuvable"],
  [/^Customer (?:with id )?(\d+) not found$/, "Client n° $1 introuvable"],
  [/^Invitation with id=(\d+) not found$/, "Invitation n° $1 introuvable"],
  [/^Invoice with id=(\d+) not found$/, "Facture n° $1 introuvable"],
  [/^Job run with id=(\d+) not found$/, "Traitement n° $1 introuvable"],
  [/^Payment with id=(\d+) not found$/, "Paiement n° $1 introuvable"],
  [/^Plan with id=(\d+) not found$/, "Offre n° $1 introuvable"],
  [/^Session with id=(\d+) not found$/, "Session n° $1 introuvable"],
  [/^Subscription with id=(\d+) not found$/, "Abonnement n° $1 introuvable"],
  [/^Team member with id=(\d+) not found$/, "Membre n° $1 introuvable"],
  [
    /^No invoice can be issued before the settings are complete: (.+)$/,
    "Aucune facture ne peut être émise tant que les paramètres sont incomplets. Il manque\u00a0: $1",
  ],
  [
    /^No invoice can be issued before the customer (.+) is complete: (.+)$/,
    "Aucune facture ne peut être émise tant que la fiche du client $1 est incomplète. Il manque\u00a0: $2",
  ],
  [/^The invoices of (.+) are blocked$/, "Les factures de $1 sont bloquées"],
  [
    /^Missing from the settings: (.+)$/,
    "Il manque dans les paramètres\u00a0: $1",
  ],
  [
    /^Missing from the customer: (.+)$/,
    "Il manque sur la fiche du client\u00a0: $1",
  ],
  [
    /^Needed to choose a VAT regime: (.+)$/,
    "Nécessaire pour choisir un régime de TVA : $1",
  ],
  [
    /^Subscription #(\d+) is to the same product\. Cancel it immediately first\.$/,
    "L'abonnement n° $1 porte sur le même produit. Résiliez-le d'abord immédiatement.",
  ],
  [
    /^The first line must name the columns, with one called "(.+)"$/,
    "La première ligne doit nommer les colonnes, dont une appelée « $1 »",
  ],
  [
    /^The free trial of this subscription, until (\d{4}-\d{2}-\d{2}).*, cannot be billed$/,
    "L'essai gratuit de cet abonnement, jusqu'au $1, ne se facture pas",
  ],
  [
    /^The invoices of this subscription are in (\w+)$/,
    "Les factures de cet abonnement sont en $1",
  ],
  [
    /^The last invoice is dated (\d{4}-\d{2}-\d{2}).*: the next one cannot be older$/,
    "La dernière facture date du $1 : la suivante ne peut pas être plus ancienne",
  ],
  [
    /^The plans of this workspace are in (\w+)$/,
    "Les offres de cet espace sont en $1",
  ],
  [
    /^The quote opened on line (\d+) is never closed$/,
    "Le guillemet ouvert à la ligne $1 n'est jamais fermé",
  ],
  [
    /^This would leave (.+) due on the invoice instead of 0\. .+$/,
    "Il resterait $1 à payer sur la facture, au lieu de 0. Vérifiez le montant.",
  ],
  // The action center.
  [/^Overdue invoice (.+)$/, "Facture $1 en retard"],
  [
    /^(.+) is overdue and still has an outstanding balance\.$/,
    "L'échéance de $1 est passée et il reste un montant à payer.",
  ],
  [/^Subscription #(\d+) was replaced$/, "L'abonnement n° $1 a été remplacé"],
  [
    /^The customer has another subscription\. Subscription #(\d+) is no longer billed until you decide, and its debt stays due\.$/,
    "Le client a un autre abonnement. L'abonnement n° $1 n'est plus facturé jusqu'à votre décision, et sa dette reste due.",
  ],
  [
    /^Decide on the suspension of subscription #(\d+)$/,
    "Décider de la suspension de l'abonnement n° $1",
  ],
  [
    /^The oldest unpaid invoice is (\d+) days late\. .+$/,
    "La plus ancienne facture impayée a $1 jours de retard. Le service est maintenu et facturé jusqu'à ce que vous confirmiez sa suspension.",
  ],
  [/^Past due subscription #(\d+)$/, "Abonnement n° $1 impayé"],
  [
    /^Subscription #(\d+) is past due and needs billing review\.$/,
    "L'abonnement n° $1 a des factures en retard.",
  ],
  [/^Decide on invoice (.+)$/, "Décider pour la facture $1"],
  [
    /^(.+) was issued for a period that starts after the suspension of subscription #(\d+)\.$/,
    "$1 a été émise pour une période qui commence après la suspension de l'abonnement n° $2.",
  ],
  [
    /^Subscription #(\d+) is ready to resume$/,
    "L'abonnement n° $1 est prêt à reprendre",
  ],
  [
    /^Subscription #(\d+) is suspended and has no overdue debt left\.$/,
    "L'abonnement n° $1 est suspendu et n'a plus de retard.",
  ],
  [/^Contested payment of (.+)$/, "Paiement contesté de $1"],
  [
    /^The customer contests a payment of (.+) with their bank\.$/,
    "Le client conteste auprès de sa banque un paiement de $1.",
  ],
  [/^Refund due on invoice (.+)$/, "Remboursement à faire sur la facture $1"],
  [
    /^The customer paid more than what (.+) asks for\.$/,
    "Le client a payé plus que le montant de $1.",
  ],
  [
    /^Billing catch-up for subscription #(\d+)$/,
    "Rattrapage de l'abonnement n° $1",
  ],
  [
    /^Subscription #(\d+) missed several periods, which are not billed automatically\.$/,
    "L'abonnement n° $1 a manqué plusieurs périodes, qui ne sont pas facturées automatiquement.",
  ],
  [
    /^The scheduled job "(.+)" failed$/,
    "Le traitement planifié « $1 » a échoué",
  ],
  [
    /^(\d+) items were not processed\. The others were\.$/,
    "$1 éléments n'ont pas été traités. Les autres l'ont été.",
  ],
  [/^Failed payment for (.+)$/, "Paiement échoué pour $1"],
  [
    /^(.+) has a failed payment and still has an outstanding balance\.$/,
    "$1 a un paiement échoué et il reste un montant à payer.",
  ],
  // The rules of the fields.
  [/^(\w+) must be an email$/, "« $1 » doit être une adresse e-mail"],
  [/^(\w+) should not be empty$/, "« $1 » est obligatoire"],
  [
    /^(\w+) must be longer than or equal to (\d+) characters$/,
    "« $1 » doit avoir $2 caractères au moins",
  ],
  [
    /^(\w+) must be shorter than or equal to (\d+) characters$/,
    "« $1 » doit avoir $2 caractères au plus",
  ],
  [/^(\w+) must be (\d+) bytes at most$/, "« $1 » est trop long"],
  [/^(\w+) must not be less than (-?\d+)$/, "« $1 » doit être d'au moins $2"],
  [/^(\w+) must not be greater than (-?\d+)$/, "« $1 » doit être d'au plus $2"],
  [/^(\w+) must be a URL address$/, "« $1 » doit être une adresse web"],
  [
    /^(\w+) cannot be in the future, nor before the year 2000$/,
    "« $1 » ne peut être ni dans le futur, ni avant l'an 2000",
  ],
  [
    /^(\w+) must be between the years 2000 and 2100$/,
    "« $1 » doit être entre 2000 et 2100",
  ],
  [
    /^(\w+) must be the ISO code of a currency, like EUR$/,
    "« $1 » doit être le code d'une devise, comme EUR",
  ],
  [
    /^(\w+) must be a known country$/,
    "« $1 » : choisissez un pays de la liste",
  ],
  [
    /^(\w+) must be an IBAN, like .*$/,
    "« $1 » n'est pas valable : vérifiez chaque chiffre",
  ],
  [
    /^(\w+) must be a BIC of 8 or 11 characters$/,
    "« $1 » n'est pas valable : un BIC a 8 ou 11 caractères",
  ],
];

/** The names of the fields in the rules above. */
const fields: Record<string, string> = {
  "company name": "nom de l'entreprise",
  "legal form": "forme juridique",
  "share capital": "capital social",
  address: "adresse",
  "postal code": "code postal",
  "VAT regime": "régime de TVA",
  "VAT number": "numéro de TVA",
  salesJournal: "Journal des ventes",
  bankJournal: "Journal de banque",
  customersAccount: "Compte clients",
  salesAccount: "Compte de ventes",
  salesAbroadAccount: "Compte de ventes à l'étranger",
  taxAccount: "Compte de TVA collectée",
  bankAccount: "Compte de banque",
  onlinePaymentsAccount: "Compte des paiements en ligne",
  feesAccount: "Compte des frais de paiement en ligne",
  from: "Du",
  to: "Au",
  clientId: "Identifiant API",
  clientSecret: "Secret API",
  electronicAddress: "Adresse de facturation électronique",
  organizationId: "Identifiant d'organisation",
  amount: "Montant",
  amountDue: "Montant",
  billingEmail: "E-mail de facturation",
  city: "Ville",
  code: "Code",
  companyName: "Nom de l'entreprise",
  country: "Pays",
  currency: "Devise",
  defaultCurrency: "Devise par défaut",
  description: "Description",
  dueAt: "Échéance",
  email: "E-mail",
  issuedAt: "Date d'émission",
  iban: "IBAN",
  bic: "BIC",
  name: "Nom",
  newPassword: "Nouveau mot de passe",
  paidAt: "Date de paiement",
  password: "Mot de passe",
  postalCode: "Code postal",
  quantity: "Quantité",
  reason: "Motif",
  siren: "SIREN",
  trialDays: "Jours d'essai",
  unitAmount: "Prix unitaire",
  vatNumber: "N° de TVA",
};

export function findApiTranslation(message: string): string | undefined {
  if (Object.hasOwn(messages, message)) {
    return messages[message];
  }

  for (const [pattern, translation] of patterns) {
    const match = pattern.exec(message);

    if (match) {
      return translation.replace(/\$(\d)/g, (_, index: string) => {
        // One field, or a list of them.
        return match[Number(index)]
          .split(", ")
          .map((part) => (Object.hasOwn(fields, part) ? fields[part] : part))
          .join(", ");
      });
    }
  }

  return undefined;
}

export function translateApiMessage(message: string): string {
  return findApiTranslation(message) ?? message;
}
