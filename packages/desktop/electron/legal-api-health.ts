// Sonde de l'état du serveur juridique en ligne (`praxia-legal-api`, ADR-033) pour le
// panneau « Bibliothèque juridique ». Helpers PURS (aucun import Electron) : testables en node.
//
// - `GET /health` est public : AUCUN jeton n'est envoyé (le jeton legal-api reste au backend).
// - Seuls des champs d'état sortent vers le renderer (phase, version, date, nombre de documents,
//   état par source) ; l'URL de l'archive amont et son empreinte ne sont jamais transmises.
// - Ne lève jamais : toute panne devient `offline` (réseau) ou `error` (réponse).

import { LEGAL_API_HOST } from "@praxia/outbound-firewall";

export const DEFAULT_LEGAL_API_URL = `https://${LEGAL_API_HOST}`;

export type LegalApiPhase = "starting" | "loading" | "ready" | "error" | "unknown";

export interface LegalApiSourceStatus {
  id: string;
  lastUpdate: string | null;
  documents: number | null;
  coveragePercent: number | null;
  /** Présente dans la base signée servie ; `null` si le serveur ne le dit pas (ancienne version, ancien mode). */
  served: boolean | null;
}

export interface LegalApiHealth {
  ok: boolean;
  phase: LegalApiPhase;
  baseVersion: string | null;
  builtAt: string | null;
  sourceKind: string | null;
  docCount: number | null;
  /** `null` : le serveur ne publie pas (encore) d'état par source. */
  sources: LegalApiSourceStatus[] | null;
}

export type LegalApiHealthResult =
  /** `latencyMs` : temps de réponse de `/health` mesuré par l'app (absent sur une réponse d'avant ce champ). */
  | { kind: "ok"; checkedAt: string; latencyMs?: number; health: LegalApiHealth }
  | { kind: "offline"; checkedAt: string }
  | { kind: "error"; checkedAt: string; reason: "http" | "invalid_response" | "disabled" };

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** URL de `/health` ; `null` si la recherche en ligne est désactivée ou l'adresse refusée. */
export function legalApiHealthUrl(env: NodeJS.ProcessEnv): string | null {
  if (env.PRAXIA_LEGAL_API_DISABLED === "1") return null;
  const raw = (env.PRAXIA_LEGAL_API_URL ?? DEFAULT_LEGAL_API_URL).trim();
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if ((u.pathname !== "/" && u.pathname !== "") || u.username || u.password || u.search || u.hash) return null;
  // Seul l'hôte du serveur juridique est sondé (https) ; la boucle locale reste admise pour les essais.
  const local = LOOPBACK.has(u.hostname);
  const allowed = local ? u.protocol === "http:" || u.protocol === "https:" : u.protocol === "https:" && u.hostname.toLowerCase() === LEGAL_API_HOST;
  return allowed ? `${u.protocol}//${u.host}/health` : null;
}

const SAFE_TEXT = /^[A-Za-z0-9._:-]{1,64}$/;
const SOURCE_ID = /^[a-z0-9-]{1,100}$/;
// eslint-disable-next-line security/detect-unsafe-regex
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[0-9:.]{5,12}(Z|[+-]\d{2}:\d{2}))?$/;
const PHASES: ReadonlySet<string> = new Set(["starting", "loading", "ready", "error"]);

const text = (v: unknown): string | null => (typeof v === "string" && SAFE_TEXT.test(v) ? v : null);
const date = (v: unknown): string | null =>
  typeof v === "string" && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const percent = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Ne garde que les champs d'état utiles au panneau ; `null` si la réponse n'est pas un objet. */
export function sanitizeLegalApiHealth(raw: unknown): LegalApiHealth | null {
  if (!isRecord(raw)) return null;
  const source = isRecord(raw.source) ? raw.source : null;
  const sources = Array.isArray(raw.sources)
    ? raw.sources
        .filter((s): s is Record<string, unknown> => isRecord(s) && typeof s.id === "string" && SOURCE_ID.test(s.id))
        .slice(0, 500)
        .map((s) => ({
          id: s.id as string,
          lastUpdate: date(s.lastUpdate),
          documents: count(s.documents),
          coveragePercent: percent(s.coveragePercent),
          served: typeof s.served === "boolean" ? s.served : null,
        }))
    : null;
  return {
    ok: raw.ok === true,
    phase: typeof raw.phase === "string" && PHASES.has(raw.phase) ? (raw.phase as LegalApiPhase) : "unknown",
    baseVersion: text(raw.baseVersion),
    builtAt: date(source?.builtAt),
    sourceKind: text(source?.kind),
    docCount: count(source?.docCount),
    sources,
  };
}

export async function fetchLegalApiHealth(o: {
  url: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => Date;
  /** Horloge monotone en ms (défaut `performance.now`) : mesure du temps de réponse. */
  clock?: () => number;
}): Promise<LegalApiHealthResult> {
  const checkedAt = (o.now ?? (() => new Date()))().toISOString();
  if (o.url === null) return { kind: "error", reason: "disabled", checkedAt };
  const clock = o.clock ?? (() => performance.now());
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), o.timeoutMs ?? 8_000);
  // Le délai couvre aussi la lecture du corps : une réponse figée ne bloque jamais la sonde.
  let body: unknown;
  let latencyMs = 0;
  const startedAt = clock();
  try {
    let res: Response;
    try {
      res = await (o.fetchImpl ?? fetch)(o.url, {
        method: "GET",
        headers: { accept: "application/json" },
        signal: controller.signal,
        redirect: "error",
        cache: "no-store",
      });
    } catch {
      return { kind: "offline", checkedAt };
    }
    if (!res.ok) return { kind: "error", reason: "http", checkedAt };
    try {
      body = await res.json();
    } catch {
      return controller.signal.aborted ? { kind: "offline", checkedAt } : { kind: "error", reason: "invalid_response", checkedAt };
    }
    // Temps de réponse vu par l'app : de l'envoi de la requête à la fin de la lecture de la réponse.
    latencyMs = Math.max(0, Math.round(clock() - startedAt));
  } finally {
    clearTimeout(timer);
  }
  const health = sanitizeLegalApiHealth(body);
  return health ? { kind: "ok", checkedAt, latencyMs, health } : { kind: "error", reason: "invalid_response", checkedAt };
}
