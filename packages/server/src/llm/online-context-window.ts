// Fenêtre de contexte des modèles en ligne : lue chez le fournisseur, gardée en mémoire (24 h), jamais figée par modèle.
// - OpenRouter : liste publique des hébergeurs sans conservation (sans clé ni donnée) ; la fenêtre d'un modèle est la
//   plus grande parmi ceux qui le servent, et `hostsForRequest` écarte les hébergeurs trop petits pour une requête.
// - Autres fournisseurs : leur liste `/models` (même appel que le rafraîchissement des réglages).
// Une liste vide ou sans aucun hébergeur utilisable est une panne. En cas de panne : dernière lecture, sinon la table datée de @praxia/model-selector (cf. chat-backend.ts).
import {
  listProviderModels,
  listZeroRetentionHosts,
  type FetchLike,
  type HostWindow,
  type OnlineProviderId,
} from "@praxia/model-selector";
import { responseReserveTokens } from "../api/v1/praxia/agent/compaction/conversation-budget.js";

export interface OnlineWindowTarget {
  providerId: OnlineProviderId;
  apiKey: string;
  euEndpoint?: boolean;
  productId?: string;
}

const TTL_MS = 24 * 3_600_000;
/** Après un échec, la question suivante n'attend pas une nouvelle lecture avant ce délai. */
const RETRY_MS = 60_000;
const READ_TIMEOUT_MS = 5_000;
/**
 * Caractères par jeton, compté exprès trop bas (le français tourne autour de 3,3, les codes de masquage moins) :
 * se tromper ne fait qu'écarter un hébergeur plus petit un peu trop tôt.
 */
const ROUTING_CHARS_PER_TOKEN = 2;

interface Snapshot {
  /** Fournisseur et point d'accès lus : une lecture ne vaut jamais pour un autre. */
  key: string;
  providerId: OnlineProviderId;
  nextReadAt: number;
  windows: ReadonlyMap<string, number>;
  hosts: ReadonlyMap<string, readonly HostWindow[]>;
}

let snapshot: Snapshot | null = null;
let inFlight: { key: string; done: Promise<void> } | null = null;

/** Tests uniquement. */
export function resetOnlineWindows(): void {
  snapshot = null;
  inFlight = null;
}

function largestUsable(hosts: readonly HostWindow[]): number {
  return Math.max(0, ...hosts.filter((h) => h.usable).map((h) => h.contextTokens));
}

/** Lecture du fournisseur ; null = panne (injoignable, illisible, ou liste inutilisable) : l'appelant garde la précédente. */
async function read(target: OnlineWindowTarget, fetchFn: FetchLike): Promise<{ windows: Map<string, number>; hosts: Map<string, readonly HostWindow[]> } | null> {
  if (target.providerId === "openrouter") {
    const hosts = await listZeroRetentionHosts({
      fetch: fetchFn,
      timeoutMs: READ_TIMEOUT_MS,
      ...(target.euEndpoint !== undefined ? { euEndpoint: target.euEndpoint } : {}),
    });
    if (!hosts) return null;
    const windows = new Map<string, number>();
    for (const [id, list] of hosts) {
      const largest = largestUsable(list);
      if (largest > 0) windows.set(id, largest);
    }
    return windows.size > 0 ? { windows, hosts } : null;
  }
  const list = await listProviderModels({ ...target, fetch: fetchFn, timeoutMs: READ_TIMEOUT_MS });
  if (!list.ok || list.models.length === 0) return null;
  return {
    windows: new Map(list.models.flatMap((m): Array<[string, number]> => (m.contextTokens ? [[m.id, m.contextTokens]] : []))),
    hosts: new Map(),
  };
}

/** Lit les fenêtres si la dernière lecture est absente ou périmée. Ne lève jamais : une panne garde l'état connu. */
export async function refreshOnlineWindows(
  target: OnlineWindowTarget,
  options: { fetch?: FetchLike; now?: () => number } = {},
): Promise<void> {
  const now = options.now ?? Date.now;
  const key = [target.providerId, target.euEndpoint === true ? "eu" : "", target.productId ?? ""].join("|");
  if (snapshot?.key === key && now() < snapshot.nextReadAt) return;
  if (inFlight?.key === key) return inFlight.done;
  const done = (async () => {
    const result = await read(target, options.fetch ?? ((url, init) => fetch(url, init))).catch(() => null);
    const kept = snapshot?.key === key ? snapshot : null;
    // Modèle qui n'a plus aucun hébergeur utilisable dans une liste par ailleurs lisible : sa dernière bonne lecture reste.
    for (const [id, hosts] of kept?.hosts ?? []) {
      const tokens = kept?.windows.get(id);
      if (!result || result.windows.has(id) || tokens === undefined) continue;
      result.windows.set(id, tokens);
      result.hosts.set(id, hosts);
    }
    snapshot = {
      key,
      providerId: target.providerId,
      nextReadAt: now() + (result ? TTL_MS : RETRY_MS),
      windows: result?.windows ?? kept?.windows ?? new Map(),
      hosts: result?.hosts ?? kept?.hosts ?? new Map(),
    };
  })();
  const current = { key, done };
  inFlight = current;
  try {
    await done;
  } finally {
    if (inFlight === current) inFlight = null;
  }
}

/** Fenêtre lue chez le fournisseur ; null si elle n'a pas (encore) été lue ou n'est pas publiée. */
export function readOnlineWindow(providerId: string, modelId: string): number | null {
  return snapshot?.providerId === providerId ? (snapshot.windows.get(modelId) ?? null) : null;
}

/** false : la liste lue ne donne à ce modèle aucun hébergeur au palier normal (l'exiger ferait refuser la requête). */
export function hasStandardHost(modelId: string): boolean {
  const hosts = snapshot?.providerId === "openrouter" ? snapshot.hosts.get(modelId) : undefined;
  return !hosts || hosts.some((h) => h.usable);
}

/**
 * OpenRouter ne garantit pas qu'une longue requête évite un hébergeur trop petit : étiquettes à imposer
 * (`provider.only`) quand au moins un hébergeur du modèle ne peut pas la recevoir avec la place de la réponse.
 * null = rien à imposer. Les étiquettes viennent toutes de la liste sans conservation.
 */
export function hostsForRequest(modelId: string, requestChars: number): string[] | null {
  const hosts = snapshot?.providerId === "openrouter" ? snapshot.hosts.get(modelId) : undefined;
  if (!hosts) return null;
  const needed = Math.ceil(requestChars / ROUTING_CHARS_PER_TOKEN);
  const fits = (h: HostWindow) => needed + responseReserveTokens(h.contextTokens) <= h.contextTokens;
  if (hosts.every(fits)) return null;
  const usable = hosts.filter((h) => h.usable);
  if (usable.length === 0) return null;
  const fitting = usable.filter(fits);
  const largest = largestUsable(usable);
  return (fitting.length > 0 ? fitting : usable.filter((h) => h.contextTokens === largest)).map((h) => h.tag);
}
