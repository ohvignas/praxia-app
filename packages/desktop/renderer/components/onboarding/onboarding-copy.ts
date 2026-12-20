// Textes visibles ajoutés à l'accueil (stockage, modèle, bibliothèque) : regroupés ici pour une relecture d'un seul tenant.
import { formatBytes } from "../../../electron/format-units";
import { MASKING_NUANCE } from "@/lib/provider-copy";
import type { RequirementItemKey, RequirementVolume } from "../../../electron/storage-requirement";

export const STORAGE_COPY = {
  requiredTitle: "Espace nécessaire",
  items: {
    base: "Base et pièces (réserve)",
    embedding: "Modèle de recherche dans vos pièces",
    anonymizer: "Modèle d'anonymisation",
    "chat-model": "Modèle IA de conversation",
    library: "Bibliothèque juridique",
  } satisfies Record<RequirementItemKey, string>,
  onlineNothing: "en ligne, rien à télécharger",
  modelSkippedNothing: "passé, rien à télécharger",
  volumes: {
    data: "Disque du dossier de données",
    home: "Disque du dossier personnel",
  } satisfies Record<RequirementVolume, string>,
  totalOneDisk: "Total sur ce disque",
  available: (bytes: number) => `${formatBytes(bytes, { round: "down" })} disponibles`,
  needed: (bytes: number) => `${formatBytes(bytes, { round: "up" })} nécessaires`,
  insufficient: (volume: RequirementVolume, available: number, required: number) =>
    `Espace insuffisant${volume === "home" ? " sur le disque du dossier personnel" : ""} : ${formatBytes(available, {
      round: "down",
    })} disponibles, ${formatBytes(required, { round: "up" })} nécessaires. Libérez de l'espace ou choisissez un autre dossier de données.`,
  // Spec #643 §7.1, mot pour mot.
  trialLocked: "Mode essai : les données restent dans la copie d'essai. L'emplacement ne peut pas être changé.",
} as const;

export const MODEL_COPY = {
  choiceLabel: "Où fonctionne le modèle IA ?",
  local: "Sur ce Mac",
  online: "En ligne",
  // Modèle local : aucun appel à un fournisseur d'IA (le chat passe par Ollama sur 127.0.0.1, server/src/llm/chat-backend.ts).
  // Phrase restreinte à l'IA : la recherche juridique, elle, part en ligne (cf. PRIVACY_COPY.welcome).
  localSubtitle: "Le modèle tourne sur ce Mac : vos questions et vos pièces ne sont envoyées à aucun fournisseur d'IA. Il lit aussi les pièces scannées.",
  onlineSubtitle: "Rien à télécharger : le modèle tourne chez le fournisseur choisi, avec votre clé.",
} as const;

/** Mode « En ligne » à l'étape Modèle (fournisseurs : renderer/lib/online-provider-choices.ts). */
export const ONLINE_COPY = {
  providersLabel: "Fournisseur",
  // Fournisseurs listés mais non configurables : un fait, jamais une promesse (« bientôt », forbidden-copy.test.ts).
  soonLabel: "Non pris en charge",
  // Même sens que le début validé [D] (provider-copy.ts:10-11), en plus court ; le texte complet est sous « En savoir plus ».
  sentTo: (name: string) =>
    `Vos questions, les extraits de pièces, e-mails et notes consultés et, pour les analyses, le texte des pièces partent chez ${name}, après masquage des noms de personnes.`,
  euRecommendation: "Nous recommandons un fournisseur hébergé dans l'Union européenne.",
  // Fournisseurs « Recommandé » (Mistral, Scaleway, OVHcloud : traitement dans l'UE, provider-copy.ts) ; la recommandation ci-dessus est pour les autres.
  euProcessing: "Ce fournisseur traite vos données dans l'Union européenne.",
  professionalSecrecy: "Le secret professionnel reste de votre responsabilité ; vérifiez les conditions du fournisseur.",
  // Infomaniak : identifiant de produit (entier), partie de l'adresse d'appel. Laissé vide, il est lu sur le compte.
  productIdLabel: "Identifiant de produit",
  productIdHint:
    "Nombre entier affiché dans le Manager Infomaniak. Laissez vide : « Tester la connexion » lit aussi la liste de vos produits Infomaniak avec cette clé.",
  // Aide du champ clé (Infomaniak) : le test ne fait pas qu'essayer la clé.
  keyProductLookupHint: "« Tester la connexion » lit aussi la liste de vos produits Infomaniak avec cette clé.",
  productIdAsk: (name: string, found: readonly string[]) =>
    found.length > 1
      ? `Plusieurs produits sur ce compte : ${found.join(", ")}. Saisissez l'identifiant de produit ${name} à utiliser.`
      : `Saisissez l'identifiant de produit ${name} (nombre entier, affiché dans le Manager).`,
  modelLabel: "Modèle",
  customModelLabel: "Modèle personnalisé",
  // Lot d3 : un modèle hors liste est accepté sans vérification par Praxia ; le masquage des noms de personnes reste imposé.
  customModelNote: "modèle non vérifié par Praxia",
  pricesNote: "Indicateur de prix calculé sur le modèle proposé par défaut ; tarifs relevés le 25/11/2026, à revérifier.",
} as const;

/**
 * Confidentialité : chaque phrase est calculée sur l'état réel. Preuves (relues dans le code) :
 * - stockage local : coffre SQLCipher (packages/praxia-storage/src/encrypted-db.ts) dans le dossier choisi ;
 * - recherche juridique : seule une requête préparée part, noms et identifiants retirés
 *   (packages/server/src/legal-remote/prepare-query.ts:1-17, client.ts:3,43, navigation.ts:6) ;
 * - phrase de récupération : écrite chiffrée sur le disque, jamais envoyée (packages/desktop/electron/auth/db-key.ts:67) ;
 * - compte : connexion à praxia.illith.com pour activer la licence (steps/AccountStep.tsx:59,91) ;
 * - modèle en ligne : messages masqués avant tout envoi (sauf les noms de sociétés), rien ne part si le masquage échoue
 *   (packages/server/src/llm/online-pseudonymizer.ts:1-10 ; agent/model.ts:36-41 ; openai-compat-llm-client.ts:57).
 */
export const PRIVACY_COPY = {
  welcome:
    "Vos affaires et vos pièces sont stockées sur ce Mac. La bibliothèque juridique se consulte en ligne : seuls des termes de recherche partent, après masquage des noms, jamais vos pièces ni votre phrase de récupération. Le compte sert à la licence.",
  standaloneCard: "Vos affaires et vos pièces sur cette machine ; le modèle IA sur ce Mac ou en ligne ; la recherche juridique en ligne.",
  readyModel: (location: "local" | "online", providerName?: string): string =>
    location === "online"
      ? `Modèle en ligne${providerName ? ` (${providerName})` : ""} : vos questions et les extraits de pièces utiles lui sont envoyés, après masquage des noms de personnes. Vos affaires restent stockées sur ce Mac.`
      : "Modèle sur ce Mac : vos questions et vos pièces ne sont envoyées à aucun fournisseur d'IA.",
  // Bibliothèque : seule la recherche part (requête, nombre de résultats, filtres de date), après masquage des noms,
  // et un rescan bloque l'envoi s'il reste une donnée repérée (packages/server/src/legal-remote/client.ts:163-180).
  // Modèle en ligne : les pièces ne « restent » pas sur le Mac (extraits envoyés au fournisseur), d'où la variante.
  // La réserve du masquage (MASKING_NUANCE) est sous « En savoir plus » (libraryPrivacyMore).
  libraryPrivacy: (location: "local" | "online"): string =>
    location === "online"
      ? "Pour la bibliothèque, seule votre recherche part, après masquage des noms. Le modèle en ligne reçoit vos questions et les extraits utiles ; vos affaires restent stockées sur ce Mac."
      : "Seule votre recherche part en ligne, après masquage des noms. Vos affaires et vos pièces restent sur ce Mac.",
  libraryPrivacyMore: MASKING_NUANCE,
  // Écran Prêt : même preuve que libraryPrivacy (masquage des noms, pas d'anonymisation complète).
  readyLibrary: "La recherche juridique se fait en ligne, après masquage des noms.",
} as const;

/** Étape « Votre bibliothèque juridique » (cartes pays). Chiffres et dates : `/health`, jamais dans ce texte. */
export const PACK_COPY = {
  subtitlePaid: "Choisissez le droit applicable à vos affaires.",
  subtitleFree: "La bibliothèque juridique demande une licence Praxia active.",
  franceOnline: "Codes, lois, jurisprudence et conventions collectives, consultés en ligne. Rien à télécharger.",
  franceLocal: (size: string | null): string =>
    `Codes, lois, jurisprudence et conventions collectives, téléchargés sur ce Mac${size ? ` (${size})` : ""} pour une recherche hors ligne.`,
  listOffline: "Liste indisponible hors ligne.",
  benefitsTitle: "Avec l'abonnement Praxia",
  benefits: [
    "La bibliothèque France : codes, lois, jurisprudence, conventions collectives.",
    "La recherche juridique dans Praxia, avec la date de chaque source.",
  ],
} as const;

export const LIBRARY_COPY = {
  oneLine: "Le droit se consulte en ligne sur la bibliothèque Praxia. Rien à télécharger.",
  more: "En savoir plus",
  less: "Masquer le détail",
  needs: "La recherche juridique demande une connexion internet et une licence Praxia active.",
  sourcesTitle: "Sources consultées",
  updatedOn: (date: string) => `mise à jour le ${date}`,
  responseTime: (ms: number) => `Réponse du service : ${ms} ms`,
  unavailable: "L'état de la bibliothèque juridique n'est pas disponible pour le moment. Vous le retrouverez dans Réglages › Bibliothèque légale.",
  jurisdictionsTitle: "Droit applicable",
  jurisdictionSaved: "Ce choix est enregistré sur ce Mac.",
  france: "France",
} as const;
