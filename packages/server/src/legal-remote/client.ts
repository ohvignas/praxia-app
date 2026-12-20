// Client HTTP typé de l'API juridique `praxia-legal-api` (contrat v1).
//
// - `search` n'accepte qu'un `PreparedQuery` (fabriqué par `prepareLegalQuery`) : aucune
//   question brute ne peut partir.
// - Pare-feu sortant ciblé (`decide` de @praxia/outbound-firewall) : seul l'hôte configuré
//   du serveur juridique est autorisé, et le corps est rescanné (regex PII) juste avant envoi.
// - Le jeton n'apparaît que dans l'en-tête `Authorization` ; jamais dans un journal ni une erreur.
// - Ne lève jamais : toute panne devient un code d'erreur typé.
import { decide } from "@praxia/outbound-firewall";
import {
  SearchRequestV1,
  SearchResponseV1,
  type ServerSearchFilters,
} from "@praxia/legal-api-contract";
import type { LegalApiConfig } from "./config";
import type { PreparedQuery } from "./prepare-query";
import { readServerLimit, type ServerLimit } from "./server-limits";

export type RemoteLegalError =
  | "disabled"
  | "unreachable"
  | "timeout"
  | "unauthorized"
  | "rate_limited"
  /** Serveur juridique occupé (file pleine, `retry-after` court), encore occupé après un nouvel essai. */
  | "busy"
  | "not_ready"
  | "invalid_request"
  | "blocked_by_firewall"
  | "invalid_response"
  /** Le portail a refusé le jeton : offre gratuite (abonnement résilié, `unpaid` ou inactif). */
  | "plan_free";

export type RemoteSearchResult =
  | { ok: true; data: SearchResponseV1; coldStart: boolean }
  /** `limit` : borne du serveur nommée dans un refus 400/413 (le message la dit au lieu de « réponse inutilisable »). */
  /** `retryAfterSec` : délai annoncé par un 429 (cf. `retryAfterSeconds`), pour le dire à l'avocat. */
  | { ok: false; error: RemoteLegalError; limit?: ServerLimit; retryAfterSec?: number };

export interface RemoteLegalLibrary {
  readonly host: string;
  search(q: PreparedQuery, o?: { k?: number; filters?: ServerSearchFilters }): Promise<RemoteSearchResult>;
}

export interface RemoteLegalClientOptions {
  config: LegalApiConfig;
  fetchImpl?: typeof fetch;
  /** Délai total, réveil à froid de la machine compris. */
  timeoutMs?: number;
  /** Seuil au-delà duquel la réponse est signalée « réveil à froid ». */
  coldStartMs?: number;
  now?: () => number;
  /** Attente avant un nouvel essai (tests : injectable). */
  sleep?: (ms: number) => Promise<void>;
}

/** Plus longue attente acceptée avant le nouvel essai d'une requête refusée (429, serveur occupé). */
export const BUSY_RETRY_MAX_MS = 5_000;

export const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Délai `retry-after` d'un 429 en secondes (forme numérique, 1 s à 24 h), pour le dire à l'avocat ; `undefined` sinon
 * (absent, date HTTP, hors bornes). Ne sert pas à décider d'un nouvel essai (voir `busyRetryMs`).
 */
export function retryAfterSeconds(res: Response): number | undefined {
  if (res.status !== 429) return undefined;
  const raw = res.headers.get("retry-after")?.trim() ?? "";
  if (!/^\d{1,5}$/.test(raw)) return undefined;
  const sec = Number(raw);
  return sec >= 1 && sec <= 86_400 ? sec : undefined;
}

/**
 * Délai `retry-after` d'un 429 (secondes entières, de 1 à 5) en millisecondes ; `null` sinon (absent, date, trop long :
 * quota de la minute ou du jour). Le serveur l'envoie court quand sa file est pleine.
 */
export function busyRetryMs(res: Response): number | null {
  if (res.status !== 429) return null;
  const raw = res.headers.get("retry-after")?.trim() ?? "";
  if (!/^\d{1,2}$/.test(raw)) return null;
  const ms = Number(raw) * 1000;
  return ms >= 1000 && ms <= BUSY_RETRY_MAX_MS ? ms : null;
}

export function errorForStatus(status: number): RemoteLegalError {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 429) return "rate_limited";
  if (status === 503) return "not_ready";
  if (status === 400 || status === 413 || status === 422) return "invalid_request";
  return "unreachable";
}

/** Erreur à rendre quand aucun jeton n'est disponible, d'après le motif donné par la source du jeton. */
export function errorForMissingToken(refusal: string | null): RemoteLegalError {
  switch (refusal) {
    case "plan_free":
    case "rate_limited":
      return refusal;
    case "license_invalid":
      return "unauthorized";
    case "portal_unreachable":
      return "unreachable";
    default:
      return "disabled";
  }
}

export function createRemoteLegalLibrary(o: RemoteLegalClientOptions): RemoteLegalLibrary {
  const { config } = o;
  const fetchImpl = o.fetchImpl ?? fetch;
  const timeoutMs = o.timeoutMs ?? 15_000;
  const coldStartMs = o.coldStartMs ?? 3_000;
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? defaultSleep;
  const url = `${config.baseUrl}/v1/search`;

  /** En-têtes ET corps (réponse 2xx) lus sous le même délai : un corps qui ne finit jamais ⇒ `timeout`. */
  async function post(body: string, token: string, budgetMs: number): Promise<{ res: Response; json: unknown } | RemoteLegalError> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), budgetMs);
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          authorization: `Bearer ${token}`,
        },
        body,
        signal: controller.signal,
        redirect: "error",
      });
      if (!res.ok) {
        // Refus 400/413 : petit corps `{error, limit?}` lu (sous le même délai) pour nommer la borne dépassée.
        if (res.status === 400 || res.status === 413) {
          try {
            return { res, json: await res.json() };
          } catch {
            return { res, json: undefined };
          }
        }
        void res.body?.cancel().catch(() => undefined);
        return { res, json: undefined };
      }
      try {
        return { res, json: await res.json() };
      } catch (err) {
        if (controller.signal.aborted) return "timeout";
        return err instanceof SyntaxError ? "invalid_response" : "unreachable";
      }
    } catch (err) {
      return controller.signal.aborted || (err as { name?: string })?.name === "AbortError" ? "timeout" : "unreachable";
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    host: config.host,
    async search(q, opts = {}) {
      const parsedReq = SearchRequestV1.safeParse({
        jurisdiction: "FR",
        query: q,
        k: opts.k ?? 8,
        ...(opts.filters ? { filters: opts.filters } : {}),
        detail: "d1",
      });
      if (!parsedReq.success) return { ok: false, error: "invalid_request" };
      const body = JSON.stringify(parsedReq.data);

      // Pare-feu sortant : hôte du serveur juridique seulement + rescan PII du corps.
      const verdict = decide(
        { url, method: "POST", body: parsedReq.data.query, source: "legal-api-search" },
        // allowLoopback false : le rescan PII s'applique aussi au faux serveur local des tests.
        { whitelist: [config.host], scanPii: true, allowLoopback: false },
      );
      if (verdict.decision !== "allow") return { ok: false, error: "blocked_by_firewall" };

      const begun = now();
      let busyRetried = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        const token = await config.token.get();
        if (!token) return { ok: false, error: errorForMissingToken(config.token.refusal?.() ?? null) };
        const started = now();
        // Après une attente « serveur occupé », le nouvel essai n'a que le reste du délai total.
        const got = await post(body, token, busyRetried ? Math.max(1, timeoutMs - (started - begun)) : timeoutMs);
        if (typeof got === "string") return { ok: false, error: got };
        const { res, json } = got;
        if (res.status === 401 && attempt === 0) {
          config.token.invalidate(); // jeton expiré : une seule relecture, puis abandon
          continue;
        }
        // Serveur occupé (file pleine) : un seul nouvel essai après `retry-after`, s'il est court et tient dans le délai.
        const wait = busyRetryMs(res);
        if (wait !== null && !busyRetried && now() - begun + wait < timeoutMs) {
          busyRetried = true;
          attempt -= 1;
          await sleep(wait);
          continue;
        }
        if (wait !== null) return { ok: false, error: "busy" };
        if (!res.ok) {
          const limit = readServerLimit(json);
          const retryAfterSec = retryAfterSeconds(res);
          return {
            ok: false,
            error: errorForStatus(res.status),
            ...(limit ? { limit } : {}),
            ...(retryAfterSec !== undefined ? { retryAfterSec } : {}),
          };
        }
        const parsed = SearchResponseV1.safeParse(json);
        if (!parsed.success) return { ok: false, error: "invalid_response" };
        return { ok: true, data: parsed.data, coldStart: now() - started > coldStartMs };
      }
      return { ok: false, error: "unauthorized" };
    },
  };
}

/** Message clair renvoyé à l'agent (jamais de détail technique ni de secret). */
export function remoteLegalErrorMessage(
  error: RemoteLegalError | "empty_after_redaction" | "residual_pii" | "detector_unavailable" | "detector_downloading" | "possible_name" | "name_only",
): string {
  switch (error) {
    case "name_only":
      return "Je n'envoie pas cette recherche : une fois le nom propre retiré, il ne reste aucun terme juridique à chercher. Dis à l'avocat que la recherche par nom (nom d'un arrêt, d'une loi ou d'une partie) n'est pas possible dans la bibliothèque juridique en ligne, et propose-lui de chercher par notion juridique ou par numéro d'article. Ne cite aucun article, arrêt ou chiffre de mémoire comme s'il venait de cette recherche.";
    case "disabled":
      return "La bibliothèque juridique en ligne n'est pas configurée sur ce poste (jeton absent). Réponds sans source vérifiée et signale-le à l'avocat.";
    case "unauthorized":
      return "La bibliothèque juridique en ligne a refusé l'accès (licence ou jeton expiré). Réponds sans source vérifiée et signale-le à l'avocat.";
    case "plan_free":
      return "La recherche juridique en ligne n'est pas incluse : le compte Praxia de ce poste est en offre gratuite, la bibliothèque juridique demande un abonnement. Réponds sans source vérifiée et dis-le à l'avocat.";
    case "rate_limited":
      return "La bibliothèque juridique en ligne limite temporairement les requêtes. Réessaie dans une minute ou réponds sans source vérifiée en le signalant.";
    case "busy":
      return "La bibliothèque juridique en ligne est occupée pour le moment. Réponds sans source vérifiée en le signalant à l'avocat, ou propose-lui de réessayer dans quelques instants.";
    case "timeout":
    case "unreachable":
    case "not_ready":
      return "La bibliothèque juridique en ligne est injoignable pour le moment. Réponds sans source vérifiée et signale-le à l'avocat.";
    case "blocked_by_firewall":
    case "residual_pii":
      return "Je n'envoie pas cette question : elle contient encore une donnée personnelle. Reformule-la en termes juridiques abstraits (sans nom, ni coordonnée).";
    case "detector_unavailable":
      return "Je n'envoie pas cette question : le détecteur de données personnelles de ce Mac n'est pas disponible. Réponds sans source vérifiée et signale-le à l'avocat.";
    case "detector_downloading":
      return "Je n'envoie pas cette question : le détecteur de données personnelles de ce Mac est en cours de téléchargement (une seule fois). Réponds sans source vérifiée, signale-le à l'avocat et propose de réessayer dans quelques minutes.";
    case "possible_name":
      return "Je n'envoie pas cette question : elle commence par un mot à majuscule qui pourrait être un nom de personne. Reformule-la sans aucun nom, en commençant par un terme juridique (ex. « Délai de rétractation d'une rupture conventionnelle »).";
    case "empty_after_redaction":
      return "La question ne contient plus de termes juridiques une fois les données personnelles retirées. Reformule-la en termes juridiques abstraits.";
    case "invalid_request":
    case "invalid_response":
      return "La bibliothèque juridique en ligne a renvoyé une réponse inutilisable. Réponds sans source vérifiée et signale-le à l'avocat.";
  }
}
