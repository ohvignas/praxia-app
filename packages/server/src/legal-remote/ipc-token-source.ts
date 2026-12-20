/**
 * Source du jeton `legal-api` par le canal IPC du processus (conception :
 * docs/superpowers/specs/2026-11-19-jeton-legal-api-conception.md).
 *
 * Le backend est un processus fils de l'app : il demande un jeton au processus principal par `process.send`, et le
 * reçoit par `process.on("message")`. Aucun port local, aucun fichier : le jeton ne vit qu'en mémoire, ici et dans le
 * processus principal. La demande part À LA DEMANDE (première recherche juridique sans jeton valable), jamais en boucle.
 *
 * Rien n'est journalisé : ni le jeton, ni le motif d'un refus. Un message mal formé est ignoré.
 */
import type { TokenSource } from "./config";

export const TOKEN_REQUEST = "praxia:legal-api-token:request";
export const TOKEN_REPLY = "praxia:legal-api-token";

/** Motif pour lequel le processus principal n'a pas de jeton à donner. */
export type TokenRefusal =
  | "no_license"
  | "license_invalid"
  | "plan_free"
  | "rate_limited"
  | "portal_unreachable";

const REFUSALS: ReadonlySet<string> = new Set(["no_license", "license_invalid", "plan_free", "rate_limited", "portal_unreachable"]);
const TOKEN = /^pla1\.[A-Za-z0-9_-]{1,32}\.[A-Za-z0-9_-]{1,1500}\.[A-Za-z0-9_-]{20,100}$/;
/** Un jeton dure 15 minutes ; une échéance plus lointaine que cette marge est refusée. */
const MAX_LIFETIME_MS = 16 * 60_000;

export interface TokenChannel {
  /** Envoie un message au processus principal ; `false` si le canal est fermé. */
  send(message: unknown): boolean;
  onMessage(listener: (message: unknown) => void): void;
}

export interface IpcTokenSource extends TokenSource {
  /** Dernier refus encore valable, `null` sinon (jeton présent, ou rien demandé). */
  refusal(): TokenRefusal | null;
  ready(): boolean;
}

/** Canal du processus courant, `null` s'il n'a pas été lancé avec un canal IPC. */
export function processTokenChannel(proc: NodeJS.Process = process): TokenChannel | null {
  if (typeof proc.send !== "function") return null;
  return {
    send: (message) => {
      try {
        return proc.connected === true && proc.send !== undefined && proc.send(message);
      } catch {
        return false;
      }
    },
    onMessage: (listener) => void proc.on("message", listener),
  };
}

export function createIpcTokenSource(o: {
  channel: TokenChannel;
  now?: () => number;
  /** Attente maximale de la réponse du processus principal (qui appelle le portail). */
  timeoutMs?: number;
  /** Durée pendant laquelle un refus est gardé sans redemander (le portail n'est pas rappelé à chaque question). */
  refusalTtlMs?: number;
  /** Une licence est-elle connue sur ce poste ? Sert à `ready()` tant que rien n'a encore été demandé. */
  licensed?: () => boolean;
}): IpcTokenSource {
  const now = o.now ?? Date.now;
  const timeoutMs = o.timeoutMs ?? 12_000;
  const refusalTtlMs = o.refusalTtlMs ?? 60_000;
  let cached: { token: string; expiresAtMs: number } | null = null;
  let refused: { reason: TokenRefusal; at: number } | null = null;
  let nextId = 1;
  let pending: { id: number; done: () => void } | null = null;
  let inFlight: Promise<void> | null = null;

  o.channel.onMessage((raw) => {
    if (raw === null || typeof raw !== "object") return;
    const m = raw as Record<string, unknown>;
    // Seule la réponse à la demande en cours est acceptée : jamais un jeton non sollicité.
    if (m.type !== TOKEN_REPLY || pending === null || m.id !== pending.id) return;
    const t = now();
    if (typeof m.refused === "string" && REFUSALS.has(m.refused)) {
      cached = null;
      refused = { reason: m.refused as TokenRefusal, at: t };
    } else if (
      typeof m.token === "string" &&
      TOKEN.test(m.token) &&
      typeof m.expiresAt === "number" &&
      Number.isSafeInteger(m.expiresAt) &&
      m.expiresAt * 1000 > t &&
      m.expiresAt * 1000 <= t + MAX_LIFETIME_MS
    ) {
      cached = { token: m.token, expiresAtMs: m.expiresAt * 1000 };
      refused = null;
    } else {
      return; // réponse mal formée : ignorée, la demande expirera
    }
    pending.done();
  });

  const fresh = (): string | null => (cached !== null && now() < cached.expiresAtMs - 60_000 ? cached.token : null);
  const activeRefusal = (): TokenRefusal | null => (refused !== null && now() - refused.at < refusalTtlMs ? refused.reason : null);

  function request(): Promise<void> {
    if (inFlight !== null) return inFlight;
    inFlight = new Promise<void>((resolve) => {
      const id = nextId++;
      const finish = (): void => {
        clearTimeout(timer);
        pending = null;
        inFlight = null;
        resolve();
      };
      const timer = setTimeout(() => {
        refused = { reason: "portal_unreachable", at: now() };
        finish();
      }, timeoutMs);
      pending = { id, done: finish };
      if (!o.channel.send({ type: TOKEN_REQUEST, id })) {
        refused = { reason: "portal_unreachable", at: now() };
        finish();
      }
    });
    return inFlight;
  }

  return {
    async get() {
      const have = fresh();
      if (have !== null) return have;
      if (activeRefusal() !== null) return null;
      await request();
      return fresh();
    },
    invalidate() {
      cached = null;
    },
    refusal: activeRefusal,
    // Aucune demande ici : jeton en main, refus à expliquer à l'avocat, ou licence connue. « Aucune licence » : non.
    ready() {
      if (fresh() !== null) return true;
      const reason = activeRefusal();
      if (reason !== null) return reason !== "no_license";
      return o.licensed?.() ?? false;
    },
  };
}
