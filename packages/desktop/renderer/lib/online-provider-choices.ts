// Fournisseurs proposés à l'étape Modèle (mode « En ligne »), dans l'ordre d'affichage : hébergés dans l'UE d'abord.
// Seuls les fournisseurs BRANCHÉS (fiche `OnlineProviderId`) sont configurables ; les autres sont « Bientôt » (ni clé ni
// lien) tant que leur fiche n'existe pas. Lieux : fiche du fournisseur quand elle en garantit un (`locationLabelOf`),
// sinon le texte validé de son avertissement (provider-copy.ts), jamais un lieu deviné.
import { locationLabelOf, priceTierOf, type OnlineProviderId, type PriceTier } from "@praxia/model-selector/public";

export type ProviderChoiceKey = "mistral" | "scaleway" | "ovhcloud" | "infomaniak" | "openrouter" | "openai" | "anthropic" | "google" | "other";

/** Indicateur de prix : optionnel, rien n'est affiché sans relevé. */
export interface ProviderPrice {
  /** Calculé sur le modèle proposé par défaut ; null = prix variable (aucun indicateur). */
  priceTier: PriceTier | null;
  /** Ce sur quoi porte l'indicateur (modèle, majoration), en clair. */
  basis: string;
  /** Date du relevé (ISO, jour). */
  relevéLe: string;
  urlTarifs: string;
}

/**
 * Relevé des prix officiels du 2026-11-25 (note 16), À REVÉRIFIER avant fusion.
 * Mistral Small 4 : 0,15 $ / 0,60 $ par million de jetons (entrée / sortie), +10 % sur l'adresse UE api.eu.mistral.ai
 * (https://docs.mistral.ai/inference/regional-inference), majoration appliquée ici.
 */
const MISTRAL_PRICE: ProviderPrice = {
  priceTier: priceTierOf({ input: 0.15 * 1.1, output: 0.6 * 1.1, currency: "USD" }),
  basis: "Small 4, +10 % en UE",
  relevéLe: "2026-11-25",
  urlTarifs: "https://docs.mistral.ai/inference/pricing",
};

/** OpenRouter : le prix dépend du modèle choisi, aucun indicateur. */
const OPENROUTER_PRICE: ProviderPrice = {
  priceTier: null,
  basis: "variable selon le modèle",
  relevéLe: "2026-11-25",
  urlTarifs: "https://openrouter.ai/models",
};

export interface OnlineProviderChoice {
  key: ProviderChoiceKey;
  name: string;
  /** Drapeau du lieu de traitement ; null = lieu non déterminé ou non vérifié (icône globe). */
  flag: string | null;
  /** Lieu d'hébergement affiché. */
  location: string;
  /** Hébergé dans l'Union européenne : recommandé. */
  recommended: boolean;
  /** Fiche branchée ; null = « Bientôt ». */
  providerId: OnlineProviderId | null;
  price?: ProviderPrice;
}

const FR = "\u{1F1EB}\u{1F1F7}";
const CH = "\u{1F1E8}\u{1F1ED}";

// Ordre (PROVIDER_CHOICE_ORDER) : fournisseurs branchés d'abord (UE, OpenRouter, OpenAI), puis « Bientôt disponibles ».
const ALL_CHOICES: readonly OnlineProviderChoice[] = [
  // Fiche Mistral : hôte UE imposé, lieu « UE/AELE » sourcé (providers.ts).
  { key: "mistral", name: "Mistral AI", flag: FR, location: `hébergement ${locationLabelOf("mistral") ?? "UE"}`, recommended: true, providerId: "mistral", price: MISTRAL_PRICE },
  // Fiches Scaleway (Paris, sourcé) et OVHcloud (UE, sourcé). Aucun prix relevé pour un modèle par défaut (table de
  // modèles vide, pages tarifaires en 403 au relevé du 2026-11-25, note 16) : aucun indicateur.
  { key: "scaleway", name: "Scaleway", flag: FR, location: "hébergement à Paris", recommended: true, providerId: "scaleway" },
  { key: "ovhcloud", name: "OVHcloud", flag: FR, location: "hébergement dans l'UE", recommended: true, providerId: "ovhcloud" },
  // Fiche Infomaniak : société suisse, centres de données en Suisse (page produit lue le 2026-11-26). Hors UE,
  // sous-traitants non publiés : pas de « Recommandé ». Aucun prix relevé : aucun indicateur.
  { key: "infomaniak", name: "Infomaniak", flag: CH, location: "hébergement en Suisse", recommended: false, providerId: "infomaniak" },
  // Fiche OpenRouter : relais vers plusieurs fournisseurs, aucun lieu garanti (il dépend de l'hébergeur du modèle).
  // Libellés de carte courts : la carte tient sur une ligne (294 px) ; le texte complet est dans l'avertissement.
  { key: "openrouter", name: "OpenRouter", flag: null, location: "relais, lieu de traitement variable", recommended: false, providerId: "openrouter", price: OPENROUTER_PRICE },
  // Fiche OpenAI : `regionNotice` « Traitement en Europe non garanti », sans « Recommandé ». Prix relevés
  // (gpt-5-nano, gpt-6.1-terra) mais aucun modèle par défaut proposé par Praxia (table vide) : aucun indicateur.
  { key: "openai", name: "OpenAI", flag: null, location: "société américaine, UE non garantie", recommended: false, providerId: "openai" },
  // Aucune fiche : société américaine, lieu de traitement non vérifié.
  { key: "anthropic", name: "Anthropic (Claude)", flag: null, location: "lieu de traitement non vérifié", recommended: false, providerId: null },
  { key: "google", name: "Google (Gemini)", flag: null, location: "lieu de traitement non vérifié", recommended: false, providerId: null },
  // Texte validé warning.other_compatible.
  { key: "other", name: "Autre (compatible OpenAI)", flag: null, location: "lieu selon l'adresse saisie", recommended: false, providerId: null },
];

/** Nom affiché d'un fournisseur branché. */
export function providerChoiceName(providerId: OnlineProviderId): string {
  return ONLINE_PROVIDER_CHOICES.find((c) => c.providerId === providerId)?.name ?? providerId;
}

export const ONLINE_PROVIDER_CHOICES: readonly OnlineProviderChoice[] = [
  ...ALL_CHOICES.filter((c) => c.providerId !== null),
  ...ALL_CHOICES.filter((c) => c.providerId === null),
];
