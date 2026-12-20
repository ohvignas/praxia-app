// Jeton `legal-api` : le processus principal le demande au portail avec la clé de licence du poste, et le remet au
// backend par le canal IPC du processus fils. Helpers PURS (aucun import Electron) : testables en node.
//
// - Le jeton ne vit qu'en mémoire (ici, le temps de le transmettre, puis dans le backend) : jamais sur disque,
//   jamais vers le renderer, jamais dans un journal. La clé de licence n'apparaît que dans le corps de la requête.
// - Demandé À LA DEMANDE par le backend (première recherche juridique sans jeton valable), jamais en boucle.
// - Ne lève jamais : toute panne devient un refus motivé, que le backend transforme en message clair.
// Conception : docs/superpowers/specs/2026-11-19-jeton-legal-api-conception.md.

export const TOKEN_REQUEST = "praxia:legal-api-token:request";
export const TOKEN_REPLY = "praxia:legal-api-token";

export type TokenRefusal =
  | "no_license"
  | "license_invalid"
  /** Offre gratuite (abonnement résilié ou statut inattendu) : la bibliothèque juridique demande un abonnement. */
  | "plan_free"
  | "rate_limited"
  | "portal_unreachable";

export type TokenOutcome = { token: string; expiresAt: number } | { refused: TokenRefusal };

const TOKEN = /^pla1\.[A-Za-z0-9_-]{1,32}\.[A-Za-z0-9_-]{1,1500}\.[A-Za-z0-9_-]{20,100}$/;
const PORTAL_REASONS: ReadonlySet<string> = new Set(["license_invalid", "plan_free"]);

export async function requestLegalApiToken(o: {
  portalUrl: string;
  /** Clé de licence du poste (lue dans le trousseau) ; `null` : aucune licence, le portail n'est pas appelé. */
  licenseKey: string | null;
  deviceId: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}): Promise<TokenOutcome> {
  if (o.licenseKey === null || o.licenseKey.length === 0) return { refused: "no_license" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), o.timeoutMs ?? 8_000);
  try {
    const res = await (o.fetchImpl ?? fetch)(`${o.portalUrl.replace(/\/+$/, "")}/api/legal-api-token`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ key: o.licenseKey, deviceId: o.deviceId }),
      signal: controller.signal,
      redirect: "error",
      cache: "no-store",
    });
    if (res.status === 429) return { refused: "rate_limited" };
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.status === 402) {
      // Motif repris tel quel (`plan_free` = offre gratuite) ; un motif inconnu vaut refus de licence.
      const raw = body !== null && typeof body.reason === "string" ? body.reason : "";
      const reason = PORTAL_REASONS.has(raw) ? raw : "license_invalid";
      return { refused: reason as TokenRefusal };
    }
    if (!res.ok || body === null) return { refused: "portal_unreachable" };
    const nowSec = Math.floor((o.now ?? Date.now)() / 1000);
    const { token, expiresAt } = body;
    if (typeof token !== "string" || !TOKEN.test(token)) return { refused: "portal_unreachable" };
    if (typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt) || expiresAt <= nowSec || expiresAt > nowSec + 960) {
      return { refused: "portal_unreachable" };
    }
    return { token, expiresAt };
  } catch {
    return { refused: "portal_unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * `stdio` du backend : entrée ignorée, sorties relayées, et un QUATRIÈME descripteur `ipc` pour le jeton legal-api.
 * Constante partagée par le lancement réel (`main.ts`) et par le test qui lance le binaire Electron avec ces options.
 */
export const BACKEND_STDIO: ["ignore", "pipe", "pipe", "ipc"] = ["ignore", "pipe", "pipe", "ipc"];

/** Sous-ensemble de `ChildProcess` utilisé ici (le backend, lancé avec un canal IPC). */
export interface TokenBridgeChild {
  on(event: "message", listener: (message: unknown) => void): unknown;
  send?(message: unknown): boolean;
  connected?: boolean;
}

/**
 * Répond aux demandes de jeton du backend. Une seule demande au portail à la fois, et au plus une par
 * `minIntervalMs` : entre-temps, la dernière réponse est rendue telle quelle. Un backend bogué ou compromis ne peut
 * donc pas faire appeler le portail en boucle. Un message qui n'est pas une demande bien formée est ignoré.
 */
export function attachLegalApiTokenBridge(
  child: TokenBridgeChild,
  obtain: () => Promise<TokenOutcome>,
  o: { minIntervalMs?: number; now?: () => number } = {},
): void {
  const minIntervalMs = o.minIntervalMs ?? 20_000;
  const now = o.now ?? Date.now;
  let inFlight: Promise<TokenOutcome> | null = null;
  let last: { outcome: TokenOutcome; at: number } | null = null;
  child.on("message", (raw) => {
    if (raw === null || typeof raw !== "object") return;
    const m = raw as Record<string, unknown>;
    if (m.type !== TOKEN_REQUEST || typeof m.id !== "number" || !Number.isSafeInteger(m.id)) return;
    const id = m.id;
    const recent = last !== null && now() - last.at < minIntervalMs ? last.outcome : null;
    let answer: Promise<TokenOutcome>;
    if (inFlight !== null) {
      answer = inFlight;
    } else if (recent !== null) {
      answer = Promise.resolve(recent);
    } else {
      inFlight = obtain()
        .catch((): TokenOutcome => ({ refused: "portal_unreachable" }))
        .then((outcome) => {
          last = { outcome, at: now() };
          return outcome;
        })
        .finally(() => {
          inFlight = null;
        });
      answer = inFlight;
    }
    void answer.then((outcome) => {
      if (child.connected === false || typeof child.send !== "function") return;
      try {
        child.send({ type: TOKEN_REPLY, id, ...outcome });
      } catch {
        // Backend arrêté entre-temps : rien à transmettre.
      }
    });
  });
}

/**
 * Environnement du backend pour le jeton. App construite : le jeton vient UNIQUEMENT du canal IPC, donc les
 * variables de jeton en clair héritées du système sont retirées. En développement, rien ne change.
 */
export function legalApiTokenEnv(env: NodeJS.ProcessEnv, isPackaged: boolean): NodeJS.ProcessEnv {
  if (!isPackaged) return env;
  const next: NodeJS.ProcessEnv = { ...env, PRAXIA_LEGAL_API_TOKEN_SOURCE: "ipc" };
  delete next.PRAXIA_LEGAL_API_TOKEN;
  delete next.PRAXIA_LEGAL_API_TOKEN_FILE;
  return next;
}
