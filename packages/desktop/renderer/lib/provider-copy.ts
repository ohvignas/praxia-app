// Libellés des fournisseurs d'IA en ligne : SEUL fichier où vivent les avertissements et les cases d'accord.
// Textes validés le 25/11 (coordinateur U7), révisés le 26/11 d'après la note 43 (secret professionnel) : des faits
// (pays de la société, lieu vérifié, conservation DÉCLARÉE « selon ses conditions », avec sa source), jamais une
// promesse de conformité. Règles vérifiées par provider-wording.test.ts. Une clé stable par texte : ne pas renommer.
// Forme à l'écran : la proposition courte (qui reçoit, où c'est traité) + les cases ; le texte complet et la nuance
// derrière « En savoir plus », accessibles avant de cocher.
// Les textes Eden AI, OpenAI, « sans traitement en Europe » et « autre fournisseur » sont gardés pour les tranches
// T2/T3, mais `providerWarning` n'expose que les fournisseurs branchés (`OnlineProviderId`).
import { providerSheet, type OnlineProviderId, type ProviderAckId } from "@praxia/model-selector/public";

/** Début commun [D] des avertissements. */
export const ONLINE_WARNING_START =
  "Avec un modèle en ligne, vos questions, les extraits de pièces, les e-mails et notes d'entretien consultés et, pour les analyses, le texte des pièces quittent ce Mac après masquage des noms de personnes";

/** Limite du masquage, commune à la bibliothèque juridique et au modèle en ligne. */
export const MASKING_NUANCE = "Le masquage limite les noms transmis ; il ne garantit pas l'absence de toute donnée personnelle.";

/** Phrase de nuance, sous chaque avertissement : vers le modèle en ligne, les noms de sociétés ne sont pas masqués. */
export const ONLINE_MASKING_NUANCE = `Les noms de sociétés ne sont pas masqués. ${MASKING_NUANCE}`;

const D = ONLINE_WARNING_START;

/** Textes 1 à 9. `{société}`, `{pays}`, `{adresse saisie}` : paramètres (cf. `fillWarningParams`). */
export const WARNING_TEXTS = {
  "warning.mistral": `${D}, vers Mistral AI (France), qui les traite en Europe (UE/AELE). Votre compte et votre facturation Mistral sont gérés hors de cette région ; vos dossiers restent sur ce Mac. Selon ses conditions, Mistral conserve vos requêtes 30 jours par défaut pour surveiller les abus ; l'option sans conservation (« Zero Data Retention ») n'existe qu'en offre payante.`,
  "warning.scaleway": `${D}, vers Scaleway (France), qui les traite à Paris. Selon ses conditions, Scaleway ne conserve pas vos requêtes par défaut. Après une erreur HTTP 500, une requête peut être gardée jusqu'à deux semaines pour corriger le problème ; en cas d'activité malveillante, son contenu peut être stocké temporairement. Vos dossiers restent sur ce Mac.`,
  "warning.ovhcloud": `${D}, vers OVHcloud (France), qui les traite dans l'Union européenne. Selon ses conditions, OVHcloud ne conserve que les données nécessaires à la facturation. Vos dossiers restent sur ce Mac.`,
  "warning.infomaniak": `${D}, vers Infomaniak (Suisse), qui les traite en Suisse. Selon ses conditions, Infomaniak ne conserve pas vos requêtes et ne les utilise pas pour entraîner ses modèles. Infomaniak ne publie pas la liste de ses sous-traitants. Vos dossiers restent sur ce Mac.`,
  "warning.edenai": `${D}, vers Eden AI (Lyon), qui les transmet au fournisseur du modèle choisi. Son point d'accès européen refuse les modèles sans infrastructure en Europe. Vos dossiers restent sur ce Mac.`,
  "warning.openai": `${D}, vers OpenAI, société américaine (États-Unis). Le traitement en Europe n'est pas garanti. Vos dossiers restent sur ce Mac.`,
  "warning.no_eu_processing": `${D}, vers {société} ({pays}). Ce fournisseur ne propose pas de traitement en Europe : il peut avoir lieu hors d'Europe. Vos dossiers restent sur ce Mac.`,
  "warning.other_compatible": `${D}, vers {adresse saisie}. Praxia ne sait pas qui exploite ce service ni où il traite vos données. Vos dossiers restent sur ce Mac.`,
  "warning.openrouter": `${D}, vers OpenRouter (États-Unis) puis l'hébergeur indiqué. Le compte, la facturation et les journaux de sécurité d'OpenRouter sont aux États-Unis ; vos dossiers restent sur ce Mac.`,
  "warning.openrouter_eu": `${D}, vers le point d'accès européen d'OpenRouter puis l'hébergeur indiqué. Le compte, la facturation et les journaux de sécurité d'OpenRouter restent aux États-Unis ; vos dossiers restent sur ce Mac.`,
} as const;

export type WarningTextKey = keyof typeof WARNING_TEXTS;

/** Source d'une phrase de conservation : citation exacte, page officielle, date de lecture. */
export interface RetentionPhraseSource {
  /** Phrase affichée (traduction fidèle de `quote`). */
  phrase: string;
  /** Texte de la source, tel quel. */
  quote: string;
  url: string;
  readAt: string;
}

/** Table phrase → source des phrases de conservation traduites d'une source (vérifiée par provider-copy.test.ts). */
export const RETENTION_PHRASE_SOURCES: Partial<Record<WarningTextKey, RetentionPhraseSource>> = {
  // Politique de confidentialité Mistral lue le 2026-11-26 ; option ZDR : article d'aide n° 347612 (« available only
  // with pay-as-you-go and only for stateless API calls »), lu le même jour.
  "warning.mistral": {
    phrase:
      "Selon ses conditions, Mistral conserve vos requêtes 30 jours par défaut pour surveiller les abus ; l'option sans conservation (« Zero Data Retention ») n'existe qu'en offre payante.",
    quote:
      "we keep your Input and Output for the period necessary to generate the Output and then for thirty (30) rolling days to monitor abuse (unless zero data retention is activated)",
    url: "https://legal.mistral.ai/terms/privacy-policy",
    readAt: "2026-11-26",
  },
  // Page Scaleway « data privacy » (fiche du fournisseur, lue le 2026-11-25) : « Zero Data Retention Policy » par défaut.
  "warning.scaleway": {
    phrase: "Selon ses conditions, Scaleway ne conserve pas vos requêtes par défaut.",
    quote: "Zero Data Retention Policy",
    url: "https://www.scaleway.com/en/docs/generative-apis/reference-content/data-privacy/",
    readAt: "2026-11-25",
  },
  "warning.ovhcloud": {
    phrase: "Selon ses conditions, OVHcloud ne conserve que les données nécessaires à la facturation.",
    quote: "Zero data retention: We keep only the data required for billing purposes",
    url: "https://www.ovhcloud.com/en/public-cloud/ai-endpoints/",
    readAt: "2026-11-25",
  },
  "warning.infomaniak": {
    phrase: "Selon ses conditions, Infomaniak ne conserve pas vos requêtes et ne les utilise pas pour entraîner ses modèles.",
    quote: "Your queries are neither recorded nor used to train models or improve our services.",
    url: "https://www.infomaniak.com/en/hosting/ai-services",
    readAt: "2026-11-26",
  },
};

export interface AckCopy {
  /** Libellé de la case. */
  label: string;
  /** Phrase affichée au-dessus de la case, s'il y en a une. */
  explanation?: string;
  /** Réglage du compte chez le fournisseur (lien de la fiche). */
  link?: string;
}

/** Lien des réglages de confidentialité de la fiche ; aucun lien si la fiche n'en donne pas. */
function privacyLink(providerId: OnlineProviderId): { link?: string } {
  const url = providerSheet(providerId).privacySettingsUrl;
  return url ? { link: url } : {};
}

/** Textes 10 à 12 : une entrée par case (`ProviderAckId`). */
export const ACK_COPY: Record<ProviderAckId, AckCopy> = {
  understood: { label: "J'ai compris." },
  openrouter_zdr_only: {
    explanation:
      "Activez « ZDR only » (ne rien conserver) dans les réglages de confidentialité de votre compte OpenRouter : sinon, certains hébergeurs peuvent garder vos requêtes pour leurs contrôles de sécurité.",
    label: "J'ai activé « ZDR only »",
    ...privacyLink("openrouter"),
  },
  mistral_paid_no_training: {
    explanation: "En offre gratuite, Mistral utilise vos données pour entraîner ses modèles.",
    label: "Mon compte Mistral est en offre payante et j'ai désactivé l'entraînement",
    ...privacyLink("mistral"),
  },
};

/** Texte de chaque fournisseur BRANCHÉ. Un fournisseur ajouté sans texte ne compile pas. */
const WARNING_OF: Record<OnlineProviderId, WarningTextKey> = {
  mistral: "warning.mistral",
  openrouter: "warning.openrouter",
  scaleway: "warning.scaleway",
  ovhcloud: "warning.ovhcloud",
  infomaniak: "warning.infomaniak",
  openai: "warning.openai",
};

export interface ProviderWarning {
  /** Proposition courte à l'écran : qui reçoit, où c'est traité. */
  short: string;
  /** Texte complet, derrière « En savoir plus ». */
  full: string;
  /** Phrase de nuance, derrière « En savoir plus ». */
  nuance: string;
  /** Cases à cocher, dans l'ordre (libellés dans `ACK_COPY`). */
  ackIds: ProviderAckId[];
}

/** Première phrase du texte : de [D] jusqu'au premier point final. */
function firstSentence(text: string): string {
  const end = text.indexOf(". ");
  return end < 0 ? text : text.slice(0, end + 1);
}

export function providerWarning(providerId: OnlineProviderId, opts: { euEndpoint?: boolean } = {}): ProviderWarning {
  if (!Object.hasOwn(WARNING_OF, providerId)) throw new Error(`fournisseur non branché : ${String(providerId)}`);
  const key: WarningTextKey = providerId === "openrouter" && opts.euEndpoint ? "warning.openrouter_eu" : WARNING_OF[providerId];
  const full = WARNING_TEXTS[key];
  const sheet = providerSheet(providerId);
  // Lieu non garanti (OpenAI) : la mention de la fiche suit la proposition courte, visible sans « En savoir plus ».
  const short = sheet.regionNotice ? `${firstSentence(full)} ${sheet.regionNotice}.` : firstSentence(full);
  return { short, full, nuance: ONLINE_MASKING_NUANCE, ackIds: [...sheet.requiredAcks] };
}

/** Remplit `{société}`, `{pays}`, `{adresse saisie}` (textes 6 et 7). Un paramètre absent reste tel quel. */
export function fillWarningParams(text: string, params: Partial<Record<"société" | "pays" | "adresse saisie", string>>): string {
  return text.replace(/\{(société|pays|adresse saisie)\}/g, (match, name: "société" | "pays" | "adresse saisie") => params[name] ?? match);
}
