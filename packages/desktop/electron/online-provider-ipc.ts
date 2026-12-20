// Fournisseurs d'IA en ligne (Mistral, OpenRouter…) côté processus principal : canaux IPC.
//
// SÉCURITÉ : la clé d'API n'est JAMAIS journalisée et JAMAIS renvoyée au renderer (hasKey + 4 derniers caractères).
// Avant l'ouverture du coffre (base chiffrée fermée), la clé reste dans la mémoire du principal ; dès que le backend
// est prêt, `flushStaged` la verse au backend (table chiffrée) puis l'oublie. L'hôte appelé est celui de la fiche du
// fournisseur (aucune URL venue du renderer). Les arguments sont validés ici, et de nouveau par le backend (zod strict).
// Sans dépendance à Electron : IPC, accès au backend et fetch injectés (testable hors Electron).
import {
  acceptCustomModel,
  isAllowedCreateKeyUrl,
  isOnlineProviderId,
  listProviderModels,
  lookupProviderProducts,
  productIdProblem,
  PROVIDER_ACK_IDS,
  providerKeyProblem,
  providerSheet,
  staticModelsFor,
  testProviderKey,
  type OnlineProviderId,
  type ProviderAckId,
  type ProviderKeyTestOutcome,
  type ProviderProduct,
  type RemoteModel,
} from "@praxia/model-selector/public";

import type { SecureIpc } from "./ipc-guard";

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export const ONLINE_PROVIDER_CHANNELS = {
  list: "praxia:online-providers:list",
  setKey: "praxia:online-providers:set-key",
  clearKey: "praxia:online-providers:clear-key",
  testKey: "praxia:online-providers:test-key",
  refreshModels: "praxia:online-providers:refresh-models",
  verifyCustomModel: "praxia:online-providers:verify-custom-model",
  setAcks: "praxia:online-providers:set-acks",
  select: "praxia:online-providers:select",
  /** Reverse les clés, effacements et cases en attente (bouton « Réessayer »). */
  retry: "praxia:online-providers:retry",
  /** Ouvre la page « Créer une clé » de la fiche dans le navigateur du système (aucune URL venue du renderer). */
  openCreateKey: "praxia:online-providers:open-create-key",
} as const;

/** État de la clé d'un fournisseur vu par le renderer. Jamais la clé elle-même. */
export interface OnlineProviderKeyState {
  providerId: OnlineProviderId;
  hasKey: boolean;
  /** « …abcd » au plus. */
  keyHint: string | null;
  /** true : clé en attente dans la mémoire du principal (coffre pas encore ouvert). */
  staged: boolean;
  /** Infomaniak seulement : identifiant de produit retenu (pas un secret) ; null = à saisir. Absent pour les autres. */
  productId?: string | null;
  /** Réponse de `setKey` avec une clé et sans identifiant : produits du compte lus chez le fournisseur (peut être vide). */
  products?: ProviderProduct[];
}

/**
 * Clé qui n'a pas pu être effacée (`clear`) ou enregistrée (`save`). `keyPresent` : état réel d'après le backend ;
 * effacement non confirmé et état illisible : `true` (jamais « pas de clé » tant que l'effacement n'est pas versé).
 */
export interface OnlineProviderFailureView {
  providerId: OnlineProviderId;
  kind: "clear" | "save";
  keyPresent: boolean | null;
}

export interface OnlineProvidersState {
  /** Backend prêt (coffre ouvert). */
  ready: boolean;
  /** Vue GET /v1/settings/ai-model (AiModelSettingsView du serveur) ; null tant que le backend n'est pas prêt. */
  settings: unknown;
  /** Clés et cases en attente de versement au backend. */
  staged: OnlineProviderKeyState[];
  /** Effacements et enregistrements en échec, à afficher avec « Réessayer ». */
  failures: OnlineProviderFailureView[];
}

/** Intention d'effacement persistée hors du coffre, sans la clé (online-provider-pending.ts). */
export interface PendingClearStore {
  load(): OnlineProviderId[];
  save(ids: readonly OnlineProviderId[]): void;
}

/** Échec de versement : identifiant du fournisseur et code d'erreur seulement (journalisable). */
export interface FlushError {
  providerId: OnlineProviderId;
  kind: "clear" | "save" | "acks";
  /** `http_<statut>`, `not_ready`, `timeout` ou `network`. */
  code: string;
}

export interface FlushResult {
  flushed: OnlineProviderId[];
  failed: OnlineProviderId[];
  errors: FlushError[];
}

export interface OnlineProviderKeyTestResult {
  ok: boolean;
  outcome: ProviderKeyTestOutcome;
  message: string;
}

/** Modèle proposé (même forme que OnlineModelView du serveur). */
export interface StagedModelView {
  id: string;
  label: string;
  contextTokens: number | null;
  priceTier: null;
  origin: "table" | "verified" | "unverified";
}

/** Liste des modèles (même forme que AiModelModelsResult du serveur). */
export type StagedModelsResult =
  | { ok: true; models: StagedModelView[] }
  | { ok: false; reason: "forbidden" | "provider_error" | "no_key" | "no_product_id"; outcome?: ProviderKeyTestOutcome; message: string };

export type OnlineProviderSelection =
  | { mode: "local" }
  | { mode: "online"; providerId: OnlineProviderId; modelId: string; consent: true };

export interface OnlineProviderIpcDeps {
  /** Port + jeton de pont du backend ; null tant que le coffre n'est pas ouvert. */
  backend(): { port: number; token: string } | null;
  /** Appels en boucle locale vers le backend. */
  backendFetch?: FetchFn;
  /** Appel minimal vers le fournisseur (« Tester la clé » avant le coffre). */
  providerFetch: FetchFn;
  /** Intention d'effacement persistée ; absente : mémoire seulement. */
  pendingClear?: PendingClearStore;
  /** Navigateur du système, par la règle des liens externes (`openExternalSafely`) : renvoie son résultat. */
  openExternal?: (url: string) => Promise<"opened" | "canceled" | "refused">;
}

export interface OnlineProviderIpc {
  /**
   * Verse au backend les clés, effacements et cases en attente ; à appeler dès que le backend est prêt.
   * Un fournisseur en échec reste en attente (`failed`) sans empêcher les autres. Effacement en échec : si le moteur
   * actif est ce fournisseur en ligne (ou illisible), il repasse en local ; le choix de ce fournisseur est refusé tant
   * que l'effacement n'est pas versé (aucun envoi avec l'ancienne clé).
   */
  flushStaged(): Promise<FlushResult>;
}

/** Ligne de journal d'un versement en échec (null sinon) : identifiant et code, jamais la clé ni un extrait. */
export function flushFailureLogLine(r: FlushResult): string | null {
  if (r.errors.length === 0) return null;
  return `[online-provider] versement en échec : ${r.errors.map((e) => `${e.providerId} (${e.kind}, ${e.code})`).join(", ")}\n`;
}

/** Ouvre `url` seulement si c'est un lien « Créer une clé » permis (https, hôte de `CREATE_KEY_HOSTS`) ; renvoie le résultat. */
export async function openAllowedCreateKeyUrl(
  url: string,
  open: (url: string) => Promise<"opened" | "canceled" | "refused">,
): Promise<"opened" | "canceled" | "refused"> {
  if (!isAllowedCreateKeyUrl(url)) return "refused";
  return open(url);
}

/** Erreur d'appel au backend, avec un code sans donnée (statut HTTP, réseau, délai). */
class BackendCallError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

function errorCode(e: unknown): string {
  if (e instanceof BackendCallError) return e.code;
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return "timeout";
  return "network";
}

const ACK_IDS: readonly ProviderAckId[] = PROVIDER_ACK_IDS;
const NOT_READY = "Réglage indisponible tant que le coffre n'est pas ouvert.";

// Messages fixes : jamais l'entrée (une clé) recopiée dans une erreur.
function invalid(): never {
  throw new Error("Réglage invalide.");
}

function record(arg: unknown): Record<string, unknown> {
  return typeof arg === "object" && arg !== null && !Array.isArray(arg) ? (arg as Record<string, unknown>) : invalid();
}

function onlyKeys(o: Record<string, unknown>, allowed: readonly string[]): void {
  if (Object.keys(o).some((k) => !allowed.includes(k))) invalid();
}

function providerOf(o: Record<string, unknown>): OnlineProviderId {
  const id = o.providerId;
  return typeof id === "string" && isOnlineProviderId(id) ? id : invalid();
}

/** Même règle de format que le backend (source unique `providerKeyProblem`) ; message fixe, jamais la clé. */
function keyOf(o: Record<string, unknown>, providerId: OnlineProviderId): string {
  const key = o.apiKey;
  if (typeof key !== "string") invalid();
  const problem = providerKeyProblem(providerId, key);
  if (problem !== null) throw new Error(problem);
  return key;
}

/** Identifiant de produit (Infomaniak) : même règle que le backend (`productIdProblem`) ; message fixe, jamais la valeur. */
function productIdOf(o: Record<string, unknown>, providerId: OnlineProviderId): string {
  const problem = productIdProblem(providerId, o.productId);
  if (problem !== null) throw new Error(problem);
  return o.productId as string;
}

function modelOf(value: unknown): string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 200 ? value.trim() : invalid();
}

function acksOf(value: unknown): ProviderAckId[] {
  if (!Array.isArray(value) || value.length > ACK_IDS.length) invalid();
  return value.map((a) => (typeof a === "string" && (ACK_IDS as readonly string[]).includes(a) ? (a as ProviderAckId) : invalid()));
}

const hint = (key: string) => `…${key.slice(-4)}`;

export function registerOnlineProviderIpc(ipc: Pick<SecureIpc, "handle">, deps: OnlineProviderIpcDeps): OnlineProviderIpc {
  const backendFetch = deps.backendFetch ?? ((url, init) => fetch(url, init));
  // Mémoire du principal seulement ; vidée au versement. `null` : effacement en attente (la clé déjà enregistrée
  // dans le coffre sera effacée au versement).
  const stagedKeys = new Map<OnlineProviderId, string | null>();
  const stagedAcks = new Map<OnlineProviderId, ProviderAckId[]>();
  // Identifiant de produit (Infomaniak) en attente de versement ; pas un secret, mais jamais lu ailleurs que validé.
  // null : effacement en attente de l'identifiant enregistré (nouvelle clé sans produit unique trouvé).
  const stagedProductIds = new Map<OnlineProviderId, string | null>();
  const needsProductId = (providerId: OnlineProviderId) => providerSheet(providerId).productId !== null;
  const noProductId = (providerId: OnlineProviderId) => `Enregistrez d'abord l'identifiant de produit ${providerSheet(providerId).displayName}.`;

  async function call<T>(method: "GET" | "PUT" | "POST", path: string, body?: unknown): Promise<T> {
    const backend = deps.backend();
    if (!backend) throw new BackendCallError(NOT_READY, "not_ready");
    const res = await backendFetch(`http://127.0.0.1:${backend.port}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${backend.token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20_000),
    });
    const parsed = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      // Le backend renvoie des messages fixes (jamais la clé) ; sinon un message générique.
      const message = (parsed as { error?: { message?: unknown } } | null)?.error?.message;
      throw new BackendCallError(typeof message === "string" ? message : `Réglage refusé (HTTP ${res.status}).`, `http_${res.status}`);
    }
    return parsed as T;
  }

  const pendingClear = (providerId: OnlineProviderId) => stagedKeys.has(providerId) && stagedKeys.get(providerId) === null;
  // Effacements et enregistrements en échec (affichés avec « Réessayer ») ; vidés au versement réussi.
  const failures = new Map<OnlineProviderId, "clear" | "save">();
  // Intention persistée : fournisseurs dont l'effacement n'est pas confirmé. Au démarrage : effacement en attente
  // (retenté au versement), fournisseur interdit et échec affiché d'emblée.
  const intent = new Set<OnlineProviderId>(deps.pendingClear?.load() ?? []);
  for (const providerId of intent) {
    stagedKeys.set(providerId, null);
    failures.set(providerId, "clear");
  }
  function saveIntent(): void {
    try {
      deps.pendingClear?.save([...intent]);
    } catch (e) {
      // Blocage gardé en mémoire pour la session ; code seulement.
      process.stderr.write(`[online-provider] intention d'effacement non écrite (${(e as NodeJS.ErrnoException).code ?? "erreur"})\n`);
    }
  }
  function markIntent(providerId: OnlineProviderId, pending: boolean): void {
    if (intent.has(providerId) === pending) return;
    if (pending) intent.add(providerId);
    else intent.delete(providerId);
    saveIntent();
  }
  /** Tout envoi vers ce fournisseur (choix, test, modèles) est refusé tant que l'effacement n'est pas confirmé. */
  function assertNotBlocked(providerId: OnlineProviderId): void {
    if (pendingClear(providerId) || intent.has(providerId)) {
      throw new Error(`La clé ${providerSheet(providerId).displayName} n'a pas encore pu être effacée : choix refusé. Réessayez.`);
    }
  }
  const clearFailedMessage = (providerId: OnlineProviderId) =>
    `La clé de ${providerSheet(providerId).displayName} n'a pas pu être effacée : clé encore présente.`;

  async function failureViews(settings: unknown): Promise<OnlineProviderFailureView[]> {
    const providers = (settings as { providers?: unknown } | null)?.providers;
    const hasKeyOf = (providerId: OnlineProviderId): boolean | null => {
      if (!Array.isArray(providers)) return null;
      const p = providers.find((x: unknown) => (x as { providerId?: unknown }).providerId === providerId) as { hasKey?: unknown } | undefined;
      return typeof p?.hasKey === "boolean" ? p.hasKey : null;
    };
    return [...failures].map(([providerId, kind]) => {
      const known = hasKeyOf(providerId);
      // Effacement non confirmé : présente tant que le backend ne dit pas le contraire.
      return { providerId, kind, keyPresent: kind === "clear" ? known !== false : kind === "save" && stagedKeys.has(providerId) ? true : known };
    });
  }

  /** Effacement non versé : le moteur actif sur ce fournisseur (ou illisible) repasse en local. Au mieux, sans lever. */
  async function fallBackToLocal(providerId: OnlineProviderId): Promise<void> {
    const active = await call<{ mode?: unknown; providerId?: unknown }>("GET", "/v1/settings/ai-model").catch(() => null);
    if (active !== null && !(active.mode === "online" && active.providerId === providerId)) return;
    await call<unknown>("PUT", "/v1/settings/ai-model", { mode: "local" }).catch(() => undefined);
  }

  const stagedState = (providerId: OnlineProviderId): OnlineProviderKeyState => {
    const key = stagedKeys.get(providerId);
    return {
      providerId,
      hasKey: Boolean(key),
      keyHint: key ? hint(key) : null,
      staged: stagedKeys.has(providerId) || stagedProductIds.has(providerId),
      ...(needsProductId(providerId) ? { productId: stagedProductIds.get(providerId) ?? null } : {}),
    };
  };

  async function putProvider(body: { providerId: OnlineProviderId; apiKey?: string | null; acks?: ProviderAckId[]; productId?: string | null }) {
    const view = await call<{ hasKey: boolean; keyHint: string | null; productId?: unknown }>("PUT", "/v1/settings/ai-model/provider", body);
    return {
      providerId: body.providerId,
      hasKey: view.hasKey,
      keyHint: view.keyHint,
      staged: false,
      ...(needsProductId(body.providerId) ? { productId: typeof view.productId === "string" ? view.productId : null } : {}),
    } satisfies OnlineProviderKeyState;
  }

  ipc.handle(ONLINE_PROVIDER_CHANNELS.list, async (): Promise<OnlineProvidersState> => {
    const staged = [...new Set([...stagedKeys.keys(), ...stagedAcks.keys(), ...stagedProductIds.keys()])].map(stagedState);
    if (!deps.backend()) return { ready: false, settings: null, staged, failures: await failureViews(null) };
    const settings = await call<unknown>("GET", "/v1/settings/ai-model");
    return { ready: true, settings, staged, failures: await failureViews(settings) };
  });

  ipc.handle(ONLINE_PROVIDER_CHANNELS.setKey, async (_event, arg: unknown): Promise<OnlineProviderKeyState> => {
    const o = record(arg);
    onlyKeys(o, ["providerId", "apiKey", "productId"]);
    const providerId = providerOf(o);
    // Identifiant de produit : Infomaniak seulement, validé AVANT tout appel ; seul (sans clé) pour le corriger.
    const given = o.productId !== undefined ? productIdOf(o, providerId) : undefined;
    if (o.apiKey === undefined) {
      if (given === undefined) invalid();
      if (!deps.backend()) {
        stagedProductIds.set(providerId, given);
        return stagedState(providerId);
      }
      stagedProductIds.delete(providerId);
      return putProvider({ providerId, productId: given });
    }
    const apiKey = keyOf(o, providerId);
    // Sans identifiant fourni : produits du compte lus chez le fournisseur (même hôte imposé), avec la clé saisie.
    // Un seul produit : retenu. Plusieurs, aucun ou échec : rien de choisi d'office, saisie manuelle.
    let products: ProviderProduct[] | undefined;
    let productId: string | null | undefined = given;
    if (needsProductId(providerId) && given === undefined) {
      const found = await lookupProviderProducts({ providerId, apiKey, fetch: deps.providerFetch }).catch(() => null);
      products = found?.ok ? found.products : [];
      // Pas exactement un produit : l'ancien identifiant (autre clé, autre compte) est effacé, jamais gardé ; l'écran
      // demande la saisie avec la liste `products`.
      productId = products.length === 1 ? products[0]!.productId : null;
    }
    const withProducts = (state: OnlineProviderKeyState): OnlineProviderKeyState => (products === undefined ? state : { ...state, products });
    if (!deps.backend()) {
      // Une seule clé en attente (spec #643) : choisir un autre fournisseur efface la clé du précédent, et ses cases.
      // Un effacement en attente (`null`) d'un autre fournisseur reste : il vise une clé déjà au coffre.
      for (const [other, value] of stagedKeys) {
        if (other !== providerId && typeof value === "string") stagedKeys.delete(other);
      }
      // Cases d'accord des autres fournisseurs : effacées aussi, même sans clé en attente (elles valaient pour un
      // autre choix de fournisseur).
      for (const other of [...stagedAcks.keys()]) if (other !== providerId) stagedAcks.delete(other);
      // Identifiants de produit en attente des autres fournisseurs : effacés de même.
      for (const other of [...stagedProductIds.keys()]) if (other !== providerId) stagedProductIds.delete(other);
      stagedKeys.set(providerId, apiKey);
      if (productId !== undefined) stagedProductIds.set(providerId, productId);
      return withProducts(stagedState(providerId));
    }
    stagedKeys.delete(providerId);
    if (productId !== undefined) stagedProductIds.delete(providerId);
    const state = await putProvider({ providerId, apiKey, ...(productId !== undefined ? { productId } : {}) });
    // La nouvelle clé remplace l'ancienne au coffre : plus rien à effacer.
    failures.delete(providerId);
    markIntent(providerId, false);
    return withProducts(state);
  });

  ipc.handle(ONLINE_PROVIDER_CHANNELS.clearKey, async (_event, arg: unknown): Promise<OnlineProviderKeyState> => {
    const o = record(arg);
    onlyKeys(o, ["providerId"]);
    const providerId = providerOf(o);
    // Intention écrite AVANT l'effacement : un échec (ou un arrêt) laisse le fournisseur interdit.
    stagedKeys.set(providerId, null);
    markIntent(providerId, true);
    if (!deps.backend()) return stagedState(providerId);
    try {
      const state = await putProvider({ providerId, apiKey: null });
      if (stagedKeys.get(providerId) === null) stagedKeys.delete(providerId);
      failures.delete(providerId);
      markIntent(providerId, false);
      return state;
    } catch {
      failures.set(providerId, "clear");
      await fallBackToLocal(providerId);
      throw new Error(clearFailedMessage(providerId));
    }
  });

  ipc.handle(ONLINE_PROVIDER_CHANNELS.setAcks, async (_event, arg: unknown) => {
    const o = record(arg);
    onlyKeys(o, ["providerId", "acks"]);
    const providerId = providerOf(o);
    const acks = acksOf(o.acks);
    if (!deps.backend()) {
      stagedAcks.set(providerId, acks);
      return { providerId, acks, staged: true };
    }
    stagedAcks.delete(providerId);
    await putProvider({ providerId, acks });
    return { providerId, acks, staged: false };
  });

  ipc.handle(ONLINE_PROVIDER_CHANNELS.testKey, async (_event, arg: unknown): Promise<OnlineProviderKeyTestResult> => {
    const o = record(arg);
    onlyKeys(o, ["providerId"]);
    const providerId = providerOf(o);
    const staged = stagedKeys.get(providerId);
    // Sans clé neuve en attente, l'appel utiliserait l'ancienne clé : refus si son effacement n'est pas confirmé.
    if (typeof staged !== "string") assertNotBlocked(providerId);
    if (typeof staged === "string") {
      const productId = stagedProductIds.get(providerId);
      if (needsProductId(providerId) && typeof productId !== "string") return { ok: false, outcome: "unknown", message: noProductId(providerId) };
      // Clé pas encore versée : appel minimal direct, URL de la fiche (https, redirect: "error").
      const r = await testProviderKey({ providerId, apiKey: staged, fetch: deps.providerFetch, ...(typeof productId === "string" ? { productId } : {}) });
      return { ok: r.outcome === "ok", outcome: r.outcome, message: r.message };
    }
    if (!deps.backend()) {
      return { ok: false, outcome: "unknown", message: `Enregistrez d'abord une clé ${providerSheet(providerId).displayName}.` };
    }
    return call<OnlineProviderKeyTestResult>("POST", "/v1/settings/ai-model/test", { providerId });
  });

  // Avant le coffre (accueil) : liste lue chez le fournisseur avec la clé en attente, même forme que le backend
  // (AiModelModelsResult). OpenRouter : liste figée, sans appel réseau. Modèle personnalisé : retenu hors liste,
  // marqué « unverified » (non vérifié par Praxia), sans appel réseau ; le masquage reste imposé à l'envoi.
  async function stagedModels(providerId: OnlineProviderId, customModelId?: string): Promise<StagedModelsResult> {
    if (customModelId !== undefined) {
      const r = acceptCustomModel(providerId, customModelId);
      if (!r.ok) return { ok: false, reason: r.reason, message: r.message };
      return { ok: true, models: [{ id: r.model.id, label: r.model.id, contextTokens: null, priceTier: null, origin: "unverified" }] };
    }
    if (providerId === "openrouter") {
      return { ok: true, models: staticModelsFor("openrouter").models.map((m) => ({ id: m.id, label: m.label, contextTokens: m.contextTokens, priceTier: null, origin: "table" })) };
    }
    const apiKey = stagedKeys.get(providerId);
    if (typeof apiKey !== "string") {
      return { ok: false, reason: "no_key", message: `Enregistrez d'abord une clé ${providerSheet(providerId).displayName}.` };
    }
    const productId = stagedProductIds.get(providerId);
    if (needsProductId(providerId) && typeof productId !== "string") return { ok: false, reason: "no_product_id", message: noProductId(providerId) };
    const asView = (m: RemoteModel): StagedModelView => ({ id: m.id, label: m.id, contextTokens: m.contextTokens, priceTier: null, origin: "verified" });
    const r = await listProviderModels({ providerId, apiKey, fetch: deps.providerFetch, ...(typeof productId === "string" ? { productId } : {}) });
    return r.ok ? { ok: true, models: r.models.map(asView) } : { ok: false, reason: "provider_error", outcome: r.result.outcome, message: r.result.message };
  }

  ipc.handle(ONLINE_PROVIDER_CHANNELS.refreshModels, async (_event, arg: unknown) => {
    const o = record(arg);
    onlyKeys(o, ["providerId"]);
    const providerId = providerOf(o);
    if (typeof stagedKeys.get(providerId) !== "string") assertNotBlocked(providerId);
    if (!deps.backend()) return stagedModels(providerId);
    return call<unknown>("POST", "/v1/settings/ai-model/models", { providerId });
  });

  ipc.handle(ONLINE_PROVIDER_CHANNELS.verifyCustomModel, async (_event, arg: unknown) => {
    const o = record(arg);
    onlyKeys(o, ["providerId", "modelId"]);
    const providerId = providerOf(o);
    const modelId = modelOf(o.modelId);
    if (typeof stagedKeys.get(providerId) !== "string") assertNotBlocked(providerId);
    if (!deps.backend()) return stagedModels(providerId, modelId);
    return call<unknown>("POST", "/v1/settings/ai-model/models", { providerId, customModelId: modelId });
  });

  ipc.handle(ONLINE_PROVIDER_CHANNELS.select, async (_event, arg: unknown) => {
    const o = record(arg);
    if (o.mode === "local") {
      onlyKeys(o, ["mode"]);
      return call<unknown>("PUT", "/v1/settings/ai-model", { mode: "local" });
    }
    if (o.mode !== "online" || o.consent !== true) invalid();
    onlyKeys(o, ["mode", "providerId", "modelId", "consent"]);
    const providerId = providerOf(o);
    const modelId = modelOf(o.modelId);
    // Effacement de clé non confirmé : l'ancienne clé est peut-être encore au coffre, aucun envoi ne doit partir avec elle.
    assertNotBlocked(providerId);
    // Le backend refuse si les cases ne sont pas toutes cochées ou si le couple (fournisseur, modèle) n'est pas permis.
    return call<unknown>("PUT", "/v1/settings/ai-model", { mode: "online", providerId, modelId, consent: true });
  });

  async function flushStaged(): Promise<FlushResult> {
    const flushed: OnlineProviderId[] = [];
    const failed: OnlineProviderId[] = [];
    const errors: FlushError[] = [];
    for (const providerId of new Set([...stagedKeys.keys(), ...stagedAcks.keys(), ...stagedProductIds.keys()])) {
      const hasKey = stagedKeys.has(providerId);
      const apiKey = stagedKeys.get(providerId);
      const acks = stagedAcks.get(providerId);
      const productId = stagedProductIds.get(providerId);
      try {
        await putProvider({
          providerId,
          ...(hasKey ? { apiKey: apiKey ?? null } : {}),
          ...(acks !== undefined ? { acks } : {}),
          ...(productId !== undefined ? { productId } : {}),
        });
      } catch (e) {
        // Message du backend non recopié ; code seulement. Reste en attente pour un prochain versement.
        const kind = hasKey ? (apiKey === null ? "clear" : "save") : "acks";
        failed.push(providerId);
        errors.push({ providerId, kind, code: errorCode(e) });
        if (kind !== "acks") failures.set(providerId, kind);
        if (kind === "clear") await fallBackToLocal(providerId);
        continue;
      }
      // Seulement si la valeur en attente est celle versée : une valeur posée pendant l'`await` reste en attente.
      if (hasKey && stagedKeys.get(providerId) === apiKey) stagedKeys.delete(providerId);
      if (acks !== undefined && stagedAcks.get(providerId) === acks) stagedAcks.delete(providerId);
      if (productId !== undefined && stagedProductIds.get(providerId) === productId) stagedProductIds.delete(providerId);
      if (hasKey) {
        // Clé effacée, ou remplacée par la nouvelle : l'ancienne n'est plus au coffre.
        failures.delete(providerId);
        if (!pendingClear(providerId)) markIntent(providerId, false);
      }
      flushed.push(providerId);
    }
    return { flushed, failed, errors };
  }

  ipc.handle(ONLINE_PROVIDER_CHANNELS.retry, async (): Promise<FlushResult> => {
    if (!deps.backend()) throw new Error(NOT_READY);
    return flushStaged();
  });

  ipc.handle(ONLINE_PROVIDER_CHANNELS.openCreateKey, async (_event, arg: unknown) => {
    const o = record(arg);
    onlyKeys(o, ["providerId"]);
    const providerId = providerOf(o);
    const open = deps.openExternal ?? invalid;
    // URL de la fiche (jamais du renderer), revérifiée contre la liste fixe des hôtes.
    const result = await openAllowedCreateKeyUrl(providerSheet(providerId).createKey.url, open);
    return result === "opened" ? { opened: true as const } : { opened: false as const, reason: result };
  });

  return { flushStaged };

}
