import { z } from "zod";
import {
  isPlausibleProviderKey,
  ONLINE_PROVIDER_IDS,
  productIdProblem,
  providerKeyProblem,
  PROVIDER_ACK_IDS,
  type OnlineProviderId,
  type OnlineProviderRef,
  type PriceTier,
  type ProviderAckId,
  type ProviderKeyTestOutcome,
} from "@praxia/model-selector";
import { isAllowedOnlineModel } from "../../../../llm/openrouter.js";

/** Corps PUT /v1/settings/web-search. `perplexityKey` : absent → clé conservée ; null → clé effacée ; string → clé posée. */
export const WebSearchSettingsUpdateRequest = z.object({
  provider: z.enum(["duckduckgo", "perplexity"]),
  perplexityKey: z.string().nullable().optional(),
});
export type WebSearchSettingsUpdateRequestBody = z.infer<typeof WebSearchSettingsUpdateRequest>;

/**
 * Vue exposée par GET/PUT. La clé Perplexity n'est JAMAIS renvoyée :
 * seul `hasPerplexityKey` indique si une clé est enregistrée.
 */
export interface WebSearchSettingsView {
  provider: "duckduckgo" | "perplexity";
  hasPerplexityKey: boolean;
}

// Source unique (@praxia/model-selector) : identifiants, cases d'accord et format des clés.
const PROVIDER_IDS = ONLINE_PROVIDER_IDS;
const ACK_IDS = PROVIDER_ACK_IDS;

/** Réexporté pour les appelants existants ; défini dans @praxia/model-selector. */
export { isPlausibleProviderKey };

/**
 * Corps PUT /v1/settings/ai-model. Strict : aucun champ libre (pas d'URL — l'hôte est celui de la fiche du
 * fournisseur). Liste blanche par COUPLE (fournisseur, modèle) : `allowed` dit si le modèle est permis chez ce
 * fournisseur (table de la fiche ∪ modèles vérifiés auprès de son API). `providerId` absent : OpenRouter (historique).
 * `apiKey` : absent → conservée ; null → effacée ; string → posée (clé du fournisseur indiqué).
 * `consent` : true → consentement horodaté ; false → retiré. `acks` : cases cochées (remplace la liste).
 */
/** `productId` d'une requête : absent → rien ; null → effacement (fournisseur à identifiant seulement) ; texte → validé. */
function productIdChangeProblem(providerId: OnlineProviderId, productId: string | null | undefined): string | null {
  if (productId === undefined) return null;
  if (productId === null) return productIdProblem(providerId, "1") === null ? null : productIdProblem(providerId, null);
  return productIdProblem(providerId, productId);
}

/** En dessous, l'assistant perd le fil (même plancher que le contexte local). Le maximum n'écarte que l'absurde. */
export const MIN_CONTEXT_LIMIT = 4096;
const MAX_CONTEXT_LIMIT = 100_000_000;

export function aiModelSettingsUpdateRequest(allowed: (providerId: OnlineProviderId, modelId: string) => boolean) {
  return z
    .object({
      mode: z.enum(["local", "online"]),
      providerId: z.enum(PROVIDER_IDS).optional(),
      modelId: z.string().trim().min(1).max(200).optional(),
      apiKey: z.string().trim().nullable().optional(),
      consent: z.boolean().optional(),
      acks: z.array(z.enum(ACK_IDS)).max(ACK_IDS.length).optional(),
      euEndpoint: z.boolean().optional(),
      productId: z.string().nullable().optional(),
      // Contexte : null = Auto (toute la fenêtre du modèle) ; sinon jetons, ramenés à la fenêtre à l'usage.
      contextLimit: z.number().int().min(MIN_CONTEXT_LIMIT).max(MAX_CONTEXT_LIMIT).nullable().optional(),
    })
    .strict()
    .superRefine((body, issue) => {
      const providerId = body.providerId ?? "openrouter";
      if (body.modelId !== undefined && !allowed(providerId, body.modelId)) {
        issue.addIssue({ code: "custom", path: ["modelId"], message: "modèle non permis chez ce fournisseur" });
      }
      const keyProblem = typeof body.apiKey === "string" ? providerKeyProblem(providerId, body.apiKey) : null;
      if (keyProblem !== null) issue.addIssue({ code: "custom", path: ["apiKey"], message: keyProblem });
      // productId sans providerId : refusé, même si Infomaniak est déjà le fournisseur actif (l'identifiant ne vaut
      // que pour le fournisseur nommé dans la même requête).
      if (body.productId !== undefined && body.providerId === undefined) {
        issue.addIssue({ code: "custom", path: ["providerId"], message: "providerId exigé avec productId" });
      } else {
        const productProblem = productIdChangeProblem(providerId, body.productId);
        if (productProblem !== null) issue.addIssue({ code: "custom", path: ["productId"], message: productProblem });
      }
      if (body.euEndpoint !== undefined && providerId !== "openrouter") {
        issue.addIssue({ code: "custom", path: ["euEndpoint"], message: "option propre à OpenRouter" });
      }
    });
}

/** Schéma historique (OpenRouter, liste figée) : conservé pour les appelants existants. */
export const AiModelSettingsUpdateRequest = aiModelSettingsUpdateRequest(
  (providerId, modelId) => providerId === "openrouter" && isAllowedOnlineModel(modelId),
);
export type AiModelSettingsUpdateRequestBody = z.infer<typeof AiModelSettingsUpdateRequest>;

/** Corps POST /v1/settings/ai-model/models : rafraîchir la liste, ou vérifier un modèle personnalisé. */
export const AiModelModelsRequest = z
  .object({
    providerId: z.enum(PROVIDER_IDS),
    customModelId: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

/**
 * Corps PUT /v1/settings/ai-model/provider : réglage propre à UN fournisseur (clé, cases, option UE, identifiant de
 * produit Infomaniak), sans changer le mode ni le fournisseur actif. Strict : aucune URL (l'identifiant de produit
 * est un entier validé par `productIdProblem`, l'adresse se construit par `providerBaseUrl`). `apiKey` : absent → conservée ; null → effacée.
 */
export const ProviderSettingsUpdateRequest = z
  .object({
    providerId: z.enum(PROVIDER_IDS),
    apiKey: z.string().trim().nullable().optional(),
    acks: z.array(z.enum(ACK_IDS)).max(ACK_IDS.length).optional(),
    euEndpoint: z.boolean().optional(),
    productId: z.string().nullable().optional(),
  })
  .strict()
  .superRefine((body, issue) => {
    const keyProblem = typeof body.apiKey === "string" ? providerKeyProblem(body.providerId, body.apiKey) : null;
    if (keyProblem !== null) issue.addIssue({ code: "custom", path: ["apiKey"], message: keyProblem });
    const productProblem = productIdChangeProblem(body.providerId, body.productId);
    if (productProblem !== null) issue.addIssue({ code: "custom", path: ["productId"], message: productProblem });
    if (body.euEndpoint !== undefined && body.providerId !== "openrouter") {
      issue.addIssue({ code: "custom", path: ["euEndpoint"], message: "option propre à OpenRouter" });
    }
  });

/** Corps POST /v1/settings/ai-model/test (optionnel) : fournisseur dont la clé enregistrée est testée. */
export const AiModelTestRequest = z.object({ providerId: z.enum(PROVIDER_IDS).optional() }).strict();

/** Modèle proposé à l'interface : table datée ∪ vérifiés, avec indicateur de prix et contexte. */
export interface OnlineModelView {
  id: string;
  label: string;
  contextTokens: number | null;
  priceTier: PriceTier | null;
  /** « table » = table locale datée ; « verified » = lu chez le fournisseur ; « unverified » = modèle personnalisé, non vérifié par Praxia. */
  origin: "table" | "verified" | "unverified";
}

/** État d'un fournisseur. La clé n'est JAMAIS renvoyée : `hasKey` + `keyHint` (« …abcd ») au plus. */
export interface ProviderStatusView {
  providerId: OnlineProviderId;
  hasKey: boolean;
  keyHint: string | null;
  acks: ProviderAckId[];
  acksComplete: boolean;
  euEndpoint: boolean;
  /** Infomaniak : identifiant de produit enregistré (pas un secret) ; null = non renseigné ou sans objet. */
  productId: string | null;
  models: OnlineModelView[];
}

/** Vue GET/PUT. La clé n'est JAMAIS renvoyée : `hasKey` + `keyHint` (« …abcd ») au plus. */
export interface AiModelSettingsView {
  mode: "local" | "online";
  /** Fournisseur actif. */
  providerId: OnlineProviderId;
  modelId: string;
  models: Array<{ id: string; label: string }>;
  hasKey: boolean;
  keyHint: string | null;
  consentAt: string | null;
  /** Consentement donné sur un texte antérieur : à redemander avec le texte en vigueur. */
  consentOutdated: boolean;
  /** Moteur réellement utilisé (réglage, sinon repli dev par l'env). */
  effective: "local" | "online";
  /** Fournisseur du moteur effectif en ligne ; null en local. */
  effectiveProviderId: OnlineProviderRef | null;
  /** Un état par fournisseur branché (ordre d'affichage). */
  providers: ProviderStatusView[];
  /**
   * Fenêtre de contexte (tokens) du moteur en ligne, celle des budgets serveur.
   * Absente en local tant que le backend ne reçoit pas le num_ctx réel (C7).
   */
  contextWindow?: number;
  /** Fenêtre du modèle en ligne ; null = taille inconnue (`contextWindow` est alors une valeur prudente). Absente en local. */
  contextWindowMax?: number | null;
  /** Contexte choisi pour le modèle en ligne ; null = Auto. */
  contextLimit: number | null;
}

export interface AiModelConnectionTestResult {
  ok: boolean;
  /** Résultat typé : ok / clé refusée / réseau / quota / inconnu. */
  outcome: ProviderKeyTestOutcome;
  message: string;
}

export type AiModelModelsResult =
  | { ok: true; models: OnlineModelView[] }
  | { ok: false; reason: "forbidden" | "provider_error" | "no_key" | "no_product_id"; outcome?: ProviderKeyTestOutcome; message: string };
