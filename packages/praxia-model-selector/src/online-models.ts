// Table locale datée des modèles en ligne, par fournisseur (relevé du 2026-11-25, section « FAIT FOI »).
// Prix et contextes recopiés de la source ; un champ absent de la source reste null. La table se rafraîchit par
// l'API `/models` du fournisseur (cf. provider-client.ts) ; un modèle hors table n'est accepté qu'après vérification
// contre cette API. Pur : utilisable par le serveur, le principal et le renderer.
import type { OnlineProviderId } from "./providers.js";

export type PriceTier = "$" | "$$" | "$$$";

export interface ModelPrice {
  /** Prix par million de jetons en entrée. */
  input: number;
  /** Prix par million de jetons en sortie. */
  output: number;
  currency: "EUR" | "USD";
}

export interface OnlineModelEntry {
  id: string;
  label: string;
  /** Taille de contexte (jetons) d'après la source ; null = non publiée. */
  contextTokens: number | null;
  price: ModelPrice | null;
  /** OpenRouter seulement : tag d'endpoint exact imposé (`provider.only`) ; null ailleurs. */
  endpointTag: string | null;
  /** Niveaux de réflexion acceptés d'après la source ; absent = non relevés (aucun filtre à l'envoi). */
  reasoningEfforts?: readonly string[];
  /** Ne pas recommander (fin de vie annoncée, etc.). */
  notRecommended?: string;
}

export interface OnlineModelTable {
  providerId: OnlineProviderId;
  /** Page lue ; null si la table est vide faute de source. */
  source: string | null;
  readAt: string;
  models: readonly OnlineModelEntry[];
  /** Modèle choisi par défaut ; null = aucun tant que la liste n'a pas été lue chez le fournisseur. */
  defaultModelId: string | null;
}

/** Taux BCE de référence le plus récent à la date du relevé (1 EUR = x USD). */
export const EUR_USD_RATE = {
  value: 1.0963,
  date: "2026-11-24",
  source: "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/eurofxref-graph-usd.en.html",
} as const;

/**
 * Seuils de l'indicateur de prix, sur le coût mixte (3 × entrée + sortie) / 4 en $ par million de jetons :
 * « $ » strictement sous 0,50 ; « $$ » de 0,50 à 2 inclus ; « $$$ » au-delà de 2.
 */
export const PRICE_TIER_THRESHOLDS_USD = { cheapBelow: 0.5, expensiveAbove: 2 } as const;

export function priceTierOf(price: ModelPrice | null): PriceTier | null {
  if (!price) return null;
  const rate = price.currency === "EUR" ? EUR_USD_RATE.value : 1;
  const mixed = ((3 * price.input + price.output) / 4) * rate;
  if (mixed < PRICE_TIER_THRESHOLDS_USD.cheapBelow) return "$";
  if (mixed <= PRICE_TIER_THRESHOLDS_USD.expensiveAbove) return "$$";
  return "$$$";
}

const TABLES: Readonly<Record<OnlineProviderId, OnlineModelTable>> = {
  // Le relevé du 2026-11-25 ne donne ni identifiants ni prix pour l'API Mistral directe : table vide, liste lue
  // chez le fournisseur (`GET /v1/models`), prix non affichés tant qu'aucune source n'est relevée.
  mistral: { providerId: "mistral", source: null, readAt: "2026-11-25", models: [], defaultModelId: null },
  // Liste figée (source unique, relue par server/src/llm/openrouter.ts) : modèles à outils servis par au moins un
  // hébergeur zéro-rétention (https://openrouter.ai/api/v1/endpoints/zdr, 2026-12-06). Le premier est présélectionné à
  // l'accueil. Prix et réflexion relevés pour Qwen4 seulement. Contexte : dernière valeur connue, utilisée seulement si
  // la liste des hébergeurs n'a pas pu être lue (server/src/llm/online-context-window.ts) ; c'est la PLUS PETITE fenêtre
  // des hébergeurs (Venice, Cerebras, Venice), car sans cette liste la requête peut arriver chez n'importe lequel.
  // qwen4-max absent : servi par Alibaba seul, hors liste zéro-rétention.
  openrouter: {
    providerId: "openrouter",
    source: "https://openrouter.ai/api/v1/models",
    readAt: "2026-12-06",
    models: [
      {
        id: "qwen/qwen4-35b-a3b",
        label: "Qwen4 35B A3B (recommandé)",
        contextTokens: 500_000,
        price: { input: 0.06, output: 0.36, currency: "USD" },
        endpointTag: null,
        reasoningEfforts: ["none", "low", "high", "xhigh"],
      },
      { id: "qwen/qwen3.8-27b", label: "Qwen3.8 27B", contextTokens: 65_536, price: null, endpointTag: null },
      { id: "qwen/qwen3.6-35b-a3b", label: "Qwen3.6 35B A3B", contextTokens: 256_000, price: null, endpointTag: null },
    ],
    defaultModelId: "qwen/qwen4-35b-a3b",
  },
  // Compatibles OpenAI : aucun relevé de prix ni d'identifiants à ce jour (lot des prix) ; liste lue chez le fournisseur.
  scaleway: { providerId: "scaleway", source: null, readAt: "2026-11-25", models: [], defaultModelId: null },
  ovhcloud: { providerId: "ovhcloud", source: null, readAt: "2026-11-25", models: [], defaultModelId: null },
  // Infomaniak : aucun nom de modèle écrit d'avance (non vérifié sans appeler l'API) ; liste lue par `/models`.
  infomaniak: { providerId: "infomaniak", source: null, readAt: "2026-11-26", models: [], defaultModelId: null },
  openai: { providerId: "openai", source: null, readAt: "2026-11-25", models: [], defaultModelId: null },
};

export function staticModelsFor(id: OnlineProviderId): OnlineModelTable {
  const table = Object.prototype.hasOwnProperty.call(TABLES, id) ? TABLES[id] : undefined;
  if (!table) throw new Error(`fournisseur inconnu (${String(id)}) : aucune table de modèles`);
  return table;
}

/** Mot entier dans un identifiant : bordé par le début, la fin ou un séparateur (`/ : . _ -`). */
function hasWord(id: string, word: string): boolean {
  return id.split(/[/:._-]/).includes(word);
}

/**
 * Identifiant refusé quel que soit le fournisseur : recherche web intégrée (`search`, `:online`, `deep-research`),
 * routage automatique ou préréglage (`openrouter/auto`, `@preset/…`), modèles d'embeddings ou de modération.
 * Aussi les modèles qui cherchent EUX-MÊMES sur le web (la question partirait vers un moteur de recherche hors du
 * contrôle de Praxia) : famille Perplexity (`perplexity/…`, `sonar`, `pplx`), suffixes `online` / `web`, `grounded`,
 * `grounding`, `browsing`. Règle par le nom : les fiches ne donnent pas de capacité « recherche web » à lire.
 */
export function isForbiddenOnlineModelId(id: string): boolean {
  const v = id.trim().toLowerCase();
  if (v === "" || v.length > 200) return true;
  if (v.startsWith("@") || v === "openrouter/auto" || v.endsWith(":online")) return true;
  if (v.startsWith("perplexity/")) return true;
  if (["sonar", "pplx", "online", "web", "websearch", "grounded", "grounding", "browsing"].some((w) => hasWord(v, w))) return true;
  return /search|deep-research|embed|moderation/.test(v);
}

/** Choix du modèle de conversation, pour le calcul d'espace disque. */
export type ChatModelChoice = { kind: "local"; bytes: number } | { kind: "online"; providerId: OnlineProviderId };

/** Octets à prévoir sur le disque pour le modèle de conversation : 0 quand un fournisseur en ligne est choisi. */
export function chatModelStorageBytes(choice: ChatModelChoice): number {
  return choice.kind === "online" ? 0 : Math.max(0, choice.bytes);
}
