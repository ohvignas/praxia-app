import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import {
  PROVIDER_ACKS_VERSION,
  isOnlineProviderId,
  missingAcks,
  productIdProblem,
  type OnlineProviderId,
  type ProviderAckId,
  type RemoteModel,
} from "@praxia/model-selector";
import { DEFAULT_ONLINE_MODEL_ID } from "../llm/openrouter.js";

/**
 * Version du texte de consentement « modèle en ligne ». À incrémenter dès que la liste des
 * données envoyées s'élargit : un consentement d'une autre version (ou sans version) vaut
 * non-consentement, et l'avocat doit relire et recocher le nouveau texte.
 * v2 : ajout des notes d'entretien et de la recherche d'échéances dans les pièces.
 */
export const ONLINE_CONSENT_VERSION = 2;

/** Où tourne le modèle de conversation : sur ce Mac (défaut) ou en ligne chez un fournisseur à fiche. */
export type AiModelMode = "local" | "online";

/**
 * Réglage « Modèle IA » d'un cabinet. Les clés ne sortent jamais du serveur.
 * Toutes les clés vivent dans la base chiffrée SQLCipher (coffre du cabinet), une par fournisseur.
 */
export interface AiModelSettings {
  mode: AiModelMode;
  /** Fournisseur actif (fiche). */
  provider: OnlineProviderId;
  modelId: string;
  /** Clé du fournisseur actif. */
  apiKey: string | null;
  /** Horodatage ISO du consentement explicite (requis pour passer en ligne). */
  consentAt: string | null;
  /** Version du texte accepté (null = consentement antérieur au versionnage). */
  consentVersion: number | null;
  updatedAt: string;
  /** Cases d'accord du fournisseur actif, version courante seulement (absent = aucune). */
  acks?: readonly ProviderAckId[];
  /** Modèles vérifiés auprès de l'API du fournisseur actif (rafraîchissement ou modèle personnalisé). */
  verifiedModels?: readonly RemoteModel[];
  /** OpenRouter : point d'accès européen (compte Business). Défaut : non. */
  euEndpoint?: boolean;
  /** Infomaniak : identifiant de produit du compte (dans l'adresse d'appel) ; null = non renseigné. */
  productId?: string | null;
  /** Contexte choisi (jetons), ramené à la fenêtre du modèle à l'usage ; null ou absent = Auto (toute la fenêtre). */
  contextLimit?: number | null;
}

/** Réglage propre à un fournisseur (clé, cases, modèles vérifiés, options). */
export interface ProviderSettings {
  providerId: OnlineProviderId;
  apiKey: string | null;
  /** Cases cochées sur la version courante des textes (sinon vide). */
  acks: ProviderAckId[];
  verifiedModels: RemoteModel[];
  euEndpoint: boolean;
  /** Infomaniak : identifiant de produit (rangé dans `options_json`, à côté de `euEndpoint`, pas avec la clé). */
  productId?: string | null;
  updatedAt: string;
}

/** Consentement donné sur le texte en vigueur (seul consentement valable pour passer en ligne). */
export function hasCurrentConsent(settings: Pick<AiModelSettings, "consentAt" | "consentVersion">): boolean {
  return settings.consentAt !== null && settings.consentVersion === ONLINE_CONSENT_VERSION;
}

/** Toutes les cases exigées par la fiche du fournisseur actif sont cochées (et persistées). */
export function hasRequiredAcks(settings: Pick<AiModelSettings, "provider" | "acks">): boolean {
  return isOnlineProviderId(settings.provider) && missingAcks(settings.provider, settings.acks ?? []).length === 0;
}

export interface AiModelSettingsSetArgs {
  cabinet_id: string;
  mode: AiModelMode;
  /** undefined → conservé ; sinon fournisseur actif. */
  providerId?: OnlineProviderId;
  /** undefined → conservé ; string → remplacé. */
  modelId?: string;
  /** Clé du fournisseur actif. undefined → conservée ; null → effacée ; string → stockée. */
  apiKey?: string | null;
  /** undefined → conservé ; null → effacé ; string → stocké (avec la version courante du texte). */
  consentAt?: string | null;
  /** undefined → conservé ; null → Auto ; nombre → contexte choisi (jetons). */
  contextLimit?: number | null;
}

export interface ProviderSettingsSetArgs {
  cabinet_id: string;
  providerId: OnlineProviderId;
  /** undefined → conservée ; null → effacée ; string → stockée. */
  apiKey?: string | null;
  acks?: readonly ProviderAckId[];
  verifiedModels?: readonly RemoteModel[];
  euEndpoint?: boolean;
  /**
   * undefined → conservé ; null → effacé ; string → stocké (validé par l'appelant, cf. `productIdProblem`).
   * Un identifiant qui change (autre produit) vide les modèles vérifiés, sauf s'ils sont fournis.
   */
  productId?: string | null;
}

export interface AiModelSettingsStoreApi {
  /** null quand le cabinet n'a jamais enregistré de réglage (le repli env reste possible). */
  get(args: { cabinet_id: string }): AiModelSettings | null;
  /** Upsert. Lève si le résultat est « en ligne » sans clé ou sans consentement. */
  set(args: AiModelSettingsSetArgs): AiModelSettings;
  /** Réglage d'un fournisseur (doublures de test anciennes : absent). */
  getProvider?(args: { cabinet_id: string; providerId: OnlineProviderId }): ProviderSettings | null;
  setProvider?(args: ProviderSettingsSetArgs): ProviderSettings;
}

export class AiModelOnlineRequirementError extends Error {
  constructor() {
    super("Le mode en ligne exige une clé du fournisseur et un consentement explicite.");
    this.name = "AiModelOnlineRequirementError";
  }
}

interface Row {
  mode: string;
  provider: string;
  model_id: string;
  consent_at: string | null;
  consent_version: number | null;
  context_limit: number | null;
  updated_at: string;
}

interface ProviderRow {
  api_key_blob: string | null;
  acks_json: string;
  acks_version: number | null;
  verified_models_json: string;
  options_json: string;
  updated_at: string;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function cleanModels(raw: unknown): RemoteModel[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((m): RemoteModel[] => {
    if (typeof m !== "object" || m === null) return [];
    const r = m as Record<string, unknown>;
    if (typeof r.id !== "string") return [];
    const contextTokens = typeof r.contextTokens === "number" ? r.contextTokens : null;
    return [r.unverified === true ? { id: r.id, contextTokens, unverified: true } : { id: r.id, contextTokens }];
  });
}

export class AiModelSettingsStore implements AiModelSettingsStoreApi {
  constructor(private readonly db: DatabaseType) {}

  getProvider(args: { cabinet_id: string; providerId: OnlineProviderId }): ProviderSettings | null {
    const row = this.db
      .prepare(
        "SELECT api_key_blob, acks_json, acks_version, verified_models_json, options_json, updated_at FROM online_provider_settings WHERE cabinet_id = ? AND provider_id = ?",
      )
      .get(args.cabinet_id, args.providerId) as ProviderRow | undefined;
    if (!row) return null;
    const acks = row.acks_version === PROVIDER_ACKS_VERSION ? parseJson<unknown[]>(row.acks_json, []) : [];
    const options = parseJson<{ euEndpoint?: unknown; productId?: unknown }>(row.options_json, {});
    return {
      providerId: args.providerId,
      apiKey: row.api_key_blob,
      acks: acks.filter((a): a is ProviderAckId => typeof a === "string"),
      verifiedModels: cleanModels(parseJson<unknown>(row.verified_models_json, [])),
      euEndpoint: options.euEndpoint === true,
      // Valeur relue de la base : revalidée ici (corrompue ou d'un autre fournisseur ⇒ null, rien ne part).
      productId: productIdProblem(args.providerId, options.productId) === null ? (options.productId as string) : null,
      updatedAt: row.updated_at,
    };
  }

  setProvider(args: ProviderSettingsSetArgs): ProviderSettings {
    const prev = this.getProvider(args);
    const apiKey = args.apiKey === undefined ? (prev?.apiKey ?? null) : args.apiKey;
    const acks = args.acks ?? prev?.acks ?? [];
    const euEndpoint = args.euEndpoint ?? prev?.euEndpoint ?? false;
    const productId = args.productId === undefined ? (prev?.productId ?? null) : args.productId;
    // Autre produit : les modèles vérifiés valaient pour l'ancien (autre adresse d'appel).
    const productChanged = productId !== (prev?.productId ?? null);
    const verifiedModels = args.verifiedModels ?? (productChanged ? [] : (prev?.verifiedModels ?? []));
    if (productId !== null && productIdProblem(args.providerId, productId) !== null) throw new Error("identifiant de produit refusé");
    const updatedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO online_provider_settings (cabinet_id, provider_id, api_key_blob, acks_json, acks_version, verified_models_json, options_json, updated_at)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(cabinet_id, provider_id) DO UPDATE SET
           api_key_blob = excluded.api_key_blob,
           acks_json = excluded.acks_json,
           acks_version = excluded.acks_version,
           verified_models_json = excluded.verified_models_json,
           options_json = excluded.options_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        args.cabinet_id,
        args.providerId,
        apiKey,
        JSON.stringify([...new Set(acks)]),
        PROVIDER_ACKS_VERSION,
        JSON.stringify(verifiedModels),
        JSON.stringify(productId === null ? { euEndpoint } : { euEndpoint, productId }),
        updatedAt,
      );
    return { providerId: args.providerId, apiKey, acks: [...new Set(acks)], verifiedModels: [...verifiedModels], euEndpoint, productId, updatedAt };
  }

  get(args: { cabinet_id: string }): AiModelSettings | null {
    const row = this.db
      .prepare(
        "SELECT mode, provider, model_id, consent_at, consent_version, context_limit, updated_at FROM ai_model_settings WHERE cabinet_id = ?",
      )
      .get(args.cabinet_id) as Row | undefined;
    if (!row) return null;
    // Fournisseur inconnu en base (retiré, valeur corrompue) : fail-closed, mode local et aucune clé lue.
    const known = isOnlineProviderId(row.provider);
    const provider: OnlineProviderId = known ? (row.provider as OnlineProviderId) : "openrouter";
    const p = known ? this.getProvider({ cabinet_id: args.cabinet_id, providerId: provider }) : null;
    return {
      mode: known && row.mode === "online" ? "online" : "local",
      provider,
      modelId: row.model_id,
      apiKey: p?.apiKey ?? null,
      consentAt: row.consent_at,
      consentVersion: row.consent_version,
      updatedAt: row.updated_at,
      acks: p?.acks ?? [],
      verifiedModels: p?.verifiedModels ?? [],
      euEndpoint: p?.euEndpoint ?? false,
      productId: p?.productId ?? null,
      contextLimit: row.context_limit !== null && row.context_limit > 0 ? row.context_limit : null,
    };
  }

  set(args: AiModelSettingsSetArgs): AiModelSettings {
    const prev = this.get({ cabinet_id: args.cabinet_id });
    const provider = args.providerId ?? prev?.provider ?? "openrouter";
    const prevKey = this.getProvider({ cabinet_id: args.cabinet_id, providerId: provider })?.apiKey ?? null;
    const apiKey = args.apiKey === undefined ? prevKey : args.apiKey;
    const consentAt = args.consentAt === undefined ? (prev?.consentAt ?? null) : args.consentAt;
    const consentVersion =
      args.consentAt === undefined ? (prev?.consentVersion ?? null) : args.consentAt ? ONLINE_CONSENT_VERSION : null;
    // Changement de fournisseur sans modèle : l'ancien identifiant ne vaut pas chez le nouveau.
    const kept = args.providerId && prev && args.providerId !== prev.provider ? undefined : prev?.modelId;
    const modelId = args.modelId ?? kept ?? (provider === "openrouter" ? DEFAULT_ONLINE_MODEL_ID : "");
    if (args.mode === "online" && (!apiKey || !hasCurrentConsent({ consentAt, consentVersion }))) {
      throw new AiModelOnlineRequirementError();
    }
    const contextLimit = args.contextLimit === undefined ? (prev?.contextLimit ?? null) : args.contextLimit;
    const updatedAt = new Date().toISOString();
    const write = this.db.transaction(() => {
      if (args.apiKey !== undefined) this.setProvider({ cabinet_id: args.cabinet_id, providerId: provider, apiKey });
      this.db
        .prepare(
          `INSERT INTO ai_model_settings (cabinet_id, mode, provider, model_id, api_key_blob, consent_at, consent_version, context_limit, updated_at)
           VALUES (?,?,?,?,NULL,?,?,?,?)
           ON CONFLICT(cabinet_id) DO UPDATE SET
             mode = excluded.mode,
             provider = excluded.provider,
             model_id = excluded.model_id,
             api_key_blob = NULL,
             consent_at = excluded.consent_at,
             consent_version = excluded.consent_version,
             context_limit = excluded.context_limit,
             updated_at = excluded.updated_at`,
        )
        .run(args.cabinet_id, args.mode, provider, modelId, consentAt, consentVersion, contextLimit, updatedAt);
    });
    write();
    return this.get({ cabinet_id: args.cabinet_id }) as AiModelSettings;
  }
}
