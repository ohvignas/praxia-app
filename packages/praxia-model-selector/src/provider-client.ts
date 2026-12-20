// Appels minimaux aux fournisseurs en ligne, SANS donnée de dossier : « Tester la clé », liste des modèles, vérification
// d'un modèle personnalisé. Une seule implémentation, utilisée par le backend (clé du coffre) et par le processus
// principal (clé gardée en mémoire avant la création du coffre).
// SÉCURITÉ : l'URL est toujours celle de la fiche (https, hôte imposé), aucune redirection suivie (`redirect: "error"`),
// la clé ne part que dans l'en-tête Authorization et n'apparaît jamais dans un résultat ni un message.
// Pur (aucun import Node) : `fetch` est injecté.
import { isForbiddenOnlineModelId } from "./online-models.js";
import { productIdProblem, providerBaseUrl, providerSheet, type OnlineProviderId } from "./providers.js";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type ProviderKeyTestOutcome = "ok" | "key_refused" | "network" | "quota" | "unknown";

export interface ProviderKeyTestResult {
  outcome: ProviderKeyTestOutcome;
  /** Message français clair, sans la clé. */
  message: string;
}

export interface RemoteModel {
  id: string;
  contextTokens: number | null;
  /** Modèle personnalisé saisi par l'utilisateur : hors liste, non vérifié par Praxia (masquage toujours imposé). */
  unverified?: true;
}

export type ProviderModelsResult = { ok: true; models: RemoteModel[] } | { ok: false; result: ProviderKeyTestResult };

export type CustomModelCheck = { ok: true; model: RemoteModel } | { ok: false; reason: "forbidden"; message: string };

interface CallInput {
  providerId: OnlineProviderId;
  apiKey: string;
  fetch: FetchLike;
  /** OpenRouter : point d'accès européen (compte Business). Défaut : non. */
  euEndpoint?: boolean;
  /** Infomaniak : identifiant de produit du compte (dans l'adresse). Refusé pour tout autre fournisseur. */
  productId?: string;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

/** Taille maximale lue d'une réponse de fournisseur (liste des modèles) : au-delà, la réponse est refusée. */
export const MAX_PROVIDER_RESPONSE_BYTES = 2 * 1024 * 1024;

/**
 * Lit le corps d'une réponse comme JSON, sans jamais dépasser `maxBytes` : refus d'emblée si `Content-Length`
 * l'annonce plus grand, sinon lecture par morceaux coupée (et annulée) dès que la limite est franchie.
 * `too_large` : au-delà de la limite ; `unreadable` : pas du JSON.
 */
async function readJsonLimited(res: Response, maxBytes: number): Promise<{ ok: true; value: unknown } | { ok: false; reason: "too_large" | "unreadable" }> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, reason: "too_large" };
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    const reader = res.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done || value === undefined) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, reason: "too_large" };
        }
        chunks.push(value);
      }
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.byteLength;
    }
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { ok: false, reason: "unreadable" };
  }
}

/** URL de la fiche (jamais saisie) ; refus si elle n'est pas en https sur l'hôte imposé. */
function sheetUrl(input: CallInput, path: string): string {
  const sheet = providerSheet(input.providerId);
  const base = providerBaseUrl(input.providerId, {
    ...(input.euEndpoint !== undefined ? { euEndpoint: input.euEndpoint } : {}),
    ...(sheet.productId !== null || input.productId !== undefined ? { productId: input.productId ?? null } : {}),
  });
  const url = new URL(`${base}${path}`);
  const allowedHosts = [sheet.host, ...(sheet.euBaseUrl ? [new URL(sheet.euBaseUrl).host] : [])];
  if (url.protocol !== "https:" || !allowedHosts.includes(url.host)) {
    throw new Error(`adresse hors fiche refusée pour ${sheet.displayName}`);
  }
  return url.href;
}

async function call(input: CallInput, path: string): Promise<Response | ProviderKeyTestResult> {
  return get(input, sheetUrl(input, path));
}

async function get(input: CallInput, url: string): Promise<Response | ProviderKeyTestResult> {
  const sheet = providerSheet(input.providerId);
  try {
    return await input.fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: `Bearer ${input.apiKey}`, ...sheet.policy.headers },
      redirect: "error",
      signal: AbortSignal.timeout(input.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    return { outcome: "network", message: `${sheet.displayName} est injoignable. Vérifiez la connexion internet de ce Mac.` };
  }
}

function failure(providerId: OnlineProviderId, status: number): ProviderKeyTestResult {
  const name = providerSheet(providerId).displayName;
  if (status === 401 || status === 403) {
    return { outcome: "key_refused", message: `${name} a refusé cette clé. Vérifiez-la ou créez-en une nouvelle.` };
  }
  if (status === 402) return { outcome: "quota", message: `Le crédit de votre compte ${name} est épuisé.` };
  if (status === 429) {
    return { outcome: "quota", message: `${name} limite les appels pour le moment (quota atteint). Réessayez dans quelques instants.` };
  }
  return { outcome: "unknown", message: `${name} a répondu une erreur (code ${status}). Réessayez plus tard.` };
}

/** « Tester la clé » : appel minimal (liste des modèles, ou `/key` pour OpenRouter). */
export async function testProviderKey(input: CallInput): Promise<ProviderKeyTestResult> {
  const sheet = providerSheet(input.providerId);
  const res = await call(input, sheet.keyTestPath);
  if (!(res instanceof Response)) return res;
  if (res.ok) return { outcome: "ok", message: `Connexion réussie à ${sheet.displayName}.` };
  return failure(input.providerId, res.status);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null;
}

/**
 * Taille de contexte crédible (jetons), sinon null : l'appelant prend la source suivante. Ce n'est pas un plafond : la
 * borne haute (100 millions, cent fois les plus grandes fenêtres de 2026) n'écarte qu'une valeur absurde.
 */
export function plausibleContextTokens(v: unknown): number | null {
  const n = num(v);
  return n !== null && n >= 4_096 && n <= 100_000_000 ? n : null;
}

/** Modèle vocal (transcription, synthèse, audio), reconnu à son nom : jamais un modèle de conversation. */
function isVoiceModelId(id: string): boolean {
  return /whisper|nvr-tts|solaria|tts|speech|audio/i.test(id);
}

/**
 * OpenAI : `/models` liste aussi transcription, temps réel, images, vidéo, embeddings, modération, voix et anciens
 * modèles de complétion, sans champ de capacité. Liste positive (familles de conversation `gpt-`, `chatgpt-`, `o<n>`)
 * puis exclusions par nom.
 */
function isOpenAiChatModelId(id: string): boolean {
  if (!/^(gpt-|chatgpt-|o[1-9])/i.test(id)) return false;
  return !/transcribe|realtime|dall-e|image|sora|babbage|davinci|embedding|moderation|tts|whisper|audio|instruct|search/i.test(id);
}

/** Entrée de `/models` → modèle de conversation à outils, ou null (écarté). */
function toRemoteModel(raw: unknown, providerId: OnlineProviderId): RemoteModel | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || isForbiddenOnlineModelId(r.id) || isVoiceModelId(r.id)) return null;
  if (providerId === "openai" && !isOpenAiChatModelId(r.id)) return null;
  // Mistral : `capabilities.completion_chat` / `function_calling`.
  const caps = typeof r.capabilities === "object" && r.capabilities !== null ? (r.capabilities as Record<string, unknown>) : null;
  if (caps && (caps.completion_chat === false || caps.function_calling === false)) return null;
  // OpenRouter : `supported_parameters` doit contenir « tools ».
  if (Array.isArray(r.supported_parameters) && !r.supported_parameters.includes("tools")) return null;
  return { id: r.id, contextTokens: plausibleContextTokens(r.max_context_length) ?? plausibleContextTokens(r.context_length) };
}

/** Rafraîchissement : modèles de conversation à outils annoncés par l'API `/models` du fournisseur. */
export async function listProviderModels(input: CallInput): Promise<ProviderModelsResult> {
  const res = await call(input, "/models");
  if (!(res instanceof Response)) return { ok: false, result: res };
  if (!res.ok) return { ok: false, result: failure(input.providerId, res.status) };
  const body = await readJsonLimited(res, MAX_PROVIDER_RESPONSE_BYTES);
  if (!body.ok && body.reason === "too_large") {
    return {
      ok: false,
      result: { outcome: "unknown", message: `${providerSheet(input.providerId).displayName} a renvoyé une liste de modèles trop volumineuse.` },
    };
  }
  const data = body.ok && typeof body.value === "object" && body.value !== null ? (body.value as { data?: unknown }).data : undefined;
  if (!Array.isArray(data)) {
    return {
      ok: false,
      result: { outcome: "unknown", message: `${providerSheet(input.providerId).displayName} a renvoyé une liste de modèles illisible.` },
    };
  }
  const seen = new Set<string>();
  const models: RemoteModel[] = [];
  for (const raw of data) {
    const m = toRemoteModel(raw, input.providerId);
    if (m && !seen.has(m.id)) {
      seen.add(m.id);
      models.push(m);
    }
  }
  return { ok: true, models };
}

/** Hébergeur sans conservation d'un modèle OpenRouter. */
export interface HostWindow {
  /** Étiquette exacte, acceptée par `provider.only`. */
  tag: string;
  /** Jetons acceptés (fenêtre, ou limite d'entrée si elle est plus petite) ; 0 = taille annoncée invraisemblable. */
  contextTokens: number;
  /**
   * Taille crédible, outils acceptés, en service, au palier normal. Les paliers « priority » des modèles ouverts
   * participent au routage par défaut et coûtent plus cher : `service_tier: "default"` les écarte à l'envoi
   * (server/src/llm/openrouter.ts ; https://openrouter.ai/docs/guides/features/service-tiers, lu le 2026-12-06).
   */
  usable: boolean;
}

/** La liste complète des hébergeurs pèse environ 1,1 Mo (2026-12-06). */
const MAX_HOSTS_RESPONSE_BYTES = 8 * 1024 * 1024;

/**
 * OpenRouter : hébergeurs sans conservation de chaque modèle (`GET /endpoints/zdr`, liste publique). Aucune clé ni
 * donnée envoyée. null : injoignable ou illisible.
 */
export async function listZeroRetentionHosts(
  input: Pick<CallInput, "fetch" | "euEndpoint" | "timeoutMs">,
): Promise<Map<string, HostWindow[]> | null> {
  const url = sheetUrl({ ...input, providerId: "openrouter", apiKey: "" }, "/endpoints/zdr");
  let res: Response;
  try {
    res = await input.fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(input.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const body = await readJsonLimited(res, MAX_HOSTS_RESPONSE_BYTES);
  const data = body.ok && typeof body.value === "object" && body.value !== null ? (body.value as { data?: unknown }).data : undefined;
  if (!Array.isArray(data)) return null;
  const hosts = new Map<string, HostWindow[]>();
  for (const raw of data as unknown[]) {
    if (typeof raw !== "object" || raw === null) continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.model_id !== "string" || typeof r.tag !== "string") continue;
    const context = plausibleContextTokens(r.context_length) ?? 0;
    const list = hosts.get(r.model_id) ?? [];
    list.push({
      tag: r.tag,
      contextTokens: Math.min(context, plausibleContextTokens(r.max_prompt_tokens) ?? context),
      usable:
        context > 0 &&
        Array.isArray(r.supported_parameters) &&
        r.supported_parameters.includes("tools") &&
        (r.service_tier === null || r.service_tier === undefined) &&
        !(typeof r.status === "number" && r.status < 0),
    });
    hosts.set(r.model_id, list);
  }
  return hosts;
}

/** Identifiant de modèle : lettres, chiffres et . _ : / + - (aucune espace ni caractère de contrôle). */
const MODEL_ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9._:/+-]*$/;

/**
 * Modèle personnalisé : accepté hors liste, marqué `unverified` (non vérifié par Praxia), sans appel réseau.
 * Refusé seulement s'il est mal formé ou s'il active la recherche web intégrée ou le routage automatique.
 */
export function acceptCustomModel(_providerId: OnlineProviderId, modelId: string): CustomModelCheck {
  const id = modelId.trim();
  if (isForbiddenOnlineModelId(id) || !MODEL_ID_SHAPE.test(id)) {
    return { ok: false, reason: "forbidden", message: "Modèle refusé : identifiant invalide, recherche web ou routage automatique." };
  }
  return { ok: true, model: { id, contextTokens: null, unverified: true } };
}

/** Produit du compte chez un fournisseur à identifiant de produit (Infomaniak : `GET /1/ai`). */
export interface ProviderProduct {
  productId: string;
  name: string | null;
  account: string | null;
}

export type ProviderProductsResult = { ok: true; products: ProviderProduct[] } | { ok: false; result: ProviderKeyTestResult };

/**
 * Produits du compte, pour proposer l'identifiant de produit une fois la clé saisie (saisie manuelle toujours possible).
 * Adresse FIXE de la fiche (même hôte imposé), clé en en-tête seulement. Forme lue (doc Infomaniak du 2026-11-26) :
 * `{ result: "success", data: [{ product_id: 88353, product_name, account_name, status }] }`. Une entrée dont
 * l'identifiant n'est pas un entier valide est écartée ; une réponse d'une autre forme est un échec, jamais devinée.
 */
export async function lookupProviderProducts(input: Omit<CallInput, "productId" | "euEndpoint">): Promise<ProviderProductsResult> {
  const sheet = providerSheet(input.providerId);
  if (sheet.productId === null) throw new Error(productIdProblem(input.providerId, null) ?? "");
  const url = new URL(sheet.productId.lookupUrl);
  if (url.protocol !== "https:" || url.host !== sheet.host) throw new Error(`adresse hors fiche refusée pour ${sheet.displayName}`);
  const res = await get(input, url.href);
  if (!(res instanceof Response)) return { ok: false, result: res };
  if (!res.ok) return { ok: false, result: failure(input.providerId, res.status) };
  // Même borne que la liste des modèles : réponse d'un tiers, jamais lue sans limite.
  const read = await readJsonLimited(res, MAX_PROVIDER_RESPONSE_BYTES);
  const body = read.ok ? read.value : undefined;
  const data = typeof body === "object" && body !== null ? (body as { data?: unknown }).data : undefined;
  if (!Array.isArray(data)) {
    return { ok: false, result: { outcome: "unknown", message: `${sheet.displayName} a renvoyé une liste de produits illisible.` } };
  }
  const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, 120) : null);
  const products: ProviderProduct[] = [];
  for (const raw of data) {
    if (typeof raw !== "object" || raw === null) continue;
    const r = raw as Record<string, unknown>;
    const productId = typeof r.product_id === "number" && Number.isSafeInteger(r.product_id) ? String(r.product_id) : null;
    if (productId === null || productIdProblem(input.providerId, productId) !== null) continue;
    if (!products.some((p) => p.productId === productId)) products.push({ productId, name: text(r.product_name), account: text(r.account_name) });
  }
  return { ok: true, products };
}
