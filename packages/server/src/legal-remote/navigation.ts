// Navigation dans la bibliothèque juridique en ligne (plan 02 t2, PR 5) : références résolues (`POST /v1/resolve`),
// lecture groupée par identifiant officiel (`POST /v1/documents:batchGet`), lot de recherches (`POST /v1/search:batch`),
// citations d'un article (`GET /v1/document/<id>/citations`).
//
// Mêmes règles que `client.ts` :
// - seuls des termes préparés (`PreparedQuery`, fabriqués par `prepareLegalQuery`) ou des identifiants publics partent,
//   validés AVANT tout envoi ; aucune phrase de l'avocat ni donnée du dossier (numéro de pourvoi ou de requête refusé) ;
// - pare-feu sortant ciblé (hôte du serveur juridique seul) avec rescan PII du contenu envoyé ;
// - jeton dans l'en-tête `Authorization` seulement ; rien n'est journalisé ni mis en cache ; ne lève jamais.
//
// L'app distribuée parle un temps à un serveur plus ancien : une route inconnue répond 404 `invalid_request` ⇒
// `unsupported` ; une base sans index ou un service en chargement répond 503 ⇒ `not_ready`. Jamais de résultat faux.
import { decide } from "@praxia/outbound-firewall";
import {
  CitationsResponseV1,
  DocumentReadResponseV1,
  GetRequestV1,
  GetResponseV1,
  ResolveRequestV1,
  ResolveResponseV1,
  SearchBatchResponseV1,
  SearchRequestV1,
} from "@praxia/legal-api-contract";
import { z } from "zod";
import { busyRetryMs, defaultSleep, errorForMissingToken, errorForStatus, remoteLegalErrorMessage, type RemoteLegalError } from "./client";
import type { LegalApiConfig } from "./config";
import type { PreparedQuery } from "./prepare-query";
import { isSendableDocumentId } from "./read-document";
import type { ServedKeys } from "./served-keys";
import { readServerLimit, type ServerLimit } from "./server-limits";

export type RemoteNavigationError = RemoteLegalError | "unsupported" | "not_found";
export type NavigationResult<T> = { ok: true; data: T } | { ok: false; error: RemoteNavigationError; limit?: ServerLimit };

/**
 * Identifiants de textes et de décisions publiés acceptés pour `getDocuments`. Exclus : numéros de pourvoi, de requête,
 * d'affaire, de QPC, d'accord d'entreprise, de question écrite — ce sont des numéros que l'avocat peut tirer de son
 * propre dossier.
 */
export const NAVIGATION_ID_SCHEMES = [
  "legiarti", "legitext", "kaliarti", "kalitext", "kalicont", "jorftext", "cetatext", "constext", "judilibre",
  "nor", "eli", "ecli", "celex", "idcc", "boi",
] as const;
export type NavigationIdScheme = (typeof NAVIGATION_ID_SCHEMES)[number];
export interface NavigationIdent {
  scheme: NavigationIdScheme;
  value: string;
}
/**
 * Élément d'une lecture groupée : identifiant officiel, ou clé d'œuvre ou de version rendue par le serveur (décision TA ou
 * CAA sans identifiant officiel non ambigu). La garde « clé rendue plus tôt » vit dans `navigation-agent.ts`.
 */
export type NavigationRef = NavigationIdent | { id: string };

/** Lot de recherches côté app : au plus 5 termes (le serveur en accepte 20 ; l'assistant n'en a pas besoin de plus). */
export const NAVIGATION_BATCH_MAX = 5;
export const NAVIGATION_GET_MAX = 10;

export interface RemoteNavigation {
  resolve: (text: PreparedQuery, o?: { refDate?: string }) => Promise<NavigationResult<ResolveResponseV1>>;
  getDocuments: (ids: readonly NavigationRef[], o?: { refDate?: string; full?: boolean }) => Promise<NavigationResult<GetResponseV1>>;
  /** `GET /v1/document/:id` : repli de la lecture par clé face à un serveur dont batchGet ne connaît que les identifiants. */
  readDocument?: (id: string) => Promise<NavigationResult<DocumentReadResponseV1>>;
  searchBatch: (queries: readonly PreparedQuery[], o?: { k?: number }) => Promise<NavigationResult<SearchBatchResponseV1>>;
  citations: (
    id: string,
    o: { direction: "in" | "out"; types?: readonly string[]; limit?: number },
  ) => Promise<NavigationResult<CitationsResponseV1>>;
  /**
   * « Décisions qui citent cet article » utile sur la base servie : `GET /health` → `source.navigation.citingDecisions`
   * (index des citations entrantes ET visas de décisions). Serveur plus ancien, chargement, erreur ⇒ `false`. Sans jeton.
   */
  citingDecisionsAvailable?: () => Promise<boolean>;
}

/** Client réel : la lecture de capacité y est toujours présente. */
export type RemoteNavigationClient = RemoteNavigation & { citingDecisionsAvailable: () => Promise<boolean> };

export interface RemoteNavigationOptions {
  config: LegalApiConfig;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Clés rendues par le serveur : une clé sans forme stricte (`ja:`, `boi:`…) n'en demande les citations que si elle y est. */
  served?: ServedKeys;
}

/** Seul champ lu dans `/health` ; le reste de la réponse est ignoré. */
const HealthNavigation = z.object({
  source: z.object({ navigation: z.object({ citingDecisions: z.boolean() }).nullable().optional() }).nullable().optional(),
});

const fail = (error: RemoteNavigationError): { ok: false; error: RemoteNavigationError } => ({ ok: false, error });

export function createRemoteNavigation(o: RemoteNavigationOptions): RemoteNavigationClient {
  const { config } = o;
  const fetchImpl = o.fetchImpl ?? fetch;
  const timeoutMs = o.timeoutMs ?? 15_000;
  const sleep = o.sleep ?? defaultSleep;
  const now = o.now ?? Date.now;

  /** Un essai : en-têtes ET corps lus sous le même délai (un corps qui ne finit jamais ⇒ `timeout`). */
  async function once(
    url: string,
    method: "GET" | "POST",
    body: string | null,
    token: string,
    budgetMs: number,
    extraHeaders: Readonly<Record<string, string>>,
  ): Promise<{ res: Response; json: unknown; parsed: boolean } | RemoteLegalError> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), budgetMs);
    try {
      const res = await fetchImpl(url, {
        method,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${token}`,
          ...(body === null ? {} : { "content-type": "application/json" }),
          ...extraHeaders,
        },
        ...(body === null ? {} : { body }),
        signal: controller.signal,
        redirect: "error",
      });
      // Réponse « occupé » ou 401 : le corps n'est pas utile, on n'attend pas de le lire.
      if (res.status === 401 || busyRetryMs(res) !== null) {
        void res.body?.cancel().catch(() => undefined);
        return { res, json: null, parsed: false };
      }
      try {
        return { res, json: await res.json(), parsed: true };
      } catch (err) {
        if (controller.signal.aborted) return "timeout";
        // JSON invalide ⇒ réponse inexploitable ; corps coupé par le réseau ⇒ serveur injoignable.
        return err instanceof SyntaxError ? { res, json: null, parsed: false } : "unreachable";
      }
    } catch (err) {
      return controller.signal.aborted || (err as { name?: string })?.name === "AbortError" ? "timeout" : "unreachable";
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Envoi commun : pare-feu (hôte + rescan PII de `scanned`), jeton relu une fois sur 401, un seul nouvel essai sur
   * « serveur occupé », réponse validée par le schéma du contrat. `notFoundMeaningful` : un 404 `not_found` désigne un
   * document inconnu (citations) ; sinon tout 404 dit que le serveur ne connaît pas la route. `extraHeaders` : en-têtes
   * propres à la route.
   */
  async function send<S extends z.ZodTypeAny>(
    path: string,
    method: "GET" | "POST",
    body: string | null,
    scanned: string | undefined,
    source: string,
    schema: S,
    notFoundMeaningful = false,
    extraHeaders: Readonly<Record<string, string>> = {},
  ): Promise<NavigationResult<z.infer<S>>> {
    const url = `${config.baseUrl}${path}`;
    const verdict = decide(
      { url, method, ...(scanned === undefined ? {} : { body: scanned }), source },
      { whitelist: [config.host], scanPii: true, allowLoopback: false },
    );
    if (verdict.decision !== "allow") return fail("blocked_by_firewall");

    const begun = now();
    let busyRetried = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await config.token.get();
      if (!token) return fail(errorForMissingToken(config.token.refusal?.() ?? null));
      const got = await once(url, method, body, token, busyRetried ? Math.max(1, timeoutMs - (now() - begun)) : timeoutMs, extraHeaders);
      if (typeof got === "string") return fail(got);
      const { res, json, parsed: readOk } = got;
      if (res.status === 401 && attempt === 0) {
        config.token.invalidate();
        continue;
      }
      const wait = busyRetryMs(res);
      if (wait !== null && !busyRetried && now() - begun + wait < timeoutMs) {
        busyRetried = true;
        attempt -= 1;
        await sleep(wait);
        continue;
      }
      if (wait !== null) return fail("busy");
      if (!readOk) return fail(res.ok ? "invalid_response" : res.status === 404 ? "unsupported" : errorForStatus(res.status));
      if (res.status === 404) {
        const code = (json as { error?: unknown } | null)?.error;
        return fail(notFoundMeaningful && code === "not_found" ? "not_found" : "unsupported");
      }
      if (!res.ok) {
        const limit = res.status === 400 || res.status === 413 ? readServerLimit(json) : undefined;
        return limit ? { ok: false, error: errorForStatus(res.status), limit } : fail(errorForStatus(res.status));
      }
      const parsed = schema.safeParse(json);
      if (!parsed.success) return fail("invalid_response");
      return { ok: true, data: parsed.data as z.infer<S> };
    }
    return fail("unauthorized");
  }

  return {
    async citingDecisionsAvailable() {
      const url = `${config.baseUrl}/health`;
      const verdict = decide({ url, method: "GET", source: "legal-api-health" }, { whitelist: [config.host], scanPii: true, allowLoopback: false });
      if (verdict.decision !== "allow") return false;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, { method: "GET", headers: { accept: "application/json" }, signal: controller.signal, redirect: "error" });
        if (!res.ok) {
          void res.body?.cancel().catch(() => undefined);
          return false;
        }
        const parsed = HealthNavigation.safeParse(await res.json());
        return parsed.success && parsed.data.source?.navigation?.citingDecisions === true;
      } catch {
        return false;
      } finally {
        clearTimeout(timer);
      }
    },

    async resolve(text, opts = {}) {
      const req = ResolveRequestV1.safeParse({ jurisdiction: "FR", text, ...(opts.refDate ? { refDate: opts.refDate } : {}) });
      if (!req.success) return fail("invalid_request");
      return send("/v1/resolve", "POST", JSON.stringify(req.data), req.data.text, "legal-api-resolve", ResolveResponseV1);
    },

    async getDocuments(ids, opts = {}) {
      if (ids.length === 0 || ids.length > NAVIGATION_GET_MAX) return fail("invalid_request");
      if (!ids.every((i) => "id" in i || (NAVIGATION_ID_SCHEMES as readonly string[]).includes(i.scheme))) return fail("invalid_request");
      const req = GetRequestV1.safeParse({
        jurisdiction: "FR",
        ids: ids.map((i) => ("id" in i ? { id: i.id } : { scheme: i.scheme, value: i.value })),
        ...(opts.refDate ? { refDate: opts.refDate } : {}),
      });
      if (!req.success) return fail("invalid_request");
      // Corps tel qu'envoyé (`zone` omise : le serveur applique « all » ; `full` seulement s'il est demandé).
      const body = JSON.stringify({
        jurisdiction: "FR", ids: req.data.ids, ...(opts.refDate ? { refDate: opts.refDate } : {}), ...(opts.full === true ? { full: true } : {}),
      });
      const scanned = req.data.ids.map((i) => ("id" in i ? i.id : i.value)).join(" ");
      // Motif `ambiguous` demandé : sans lui, un identifiant qui désigne plusieurs œuvres se lirait « introuvable ».
      return send("/v1/documents:batchGet", "POST", body, scanned, "legal-api-get", GetResponseV1, false, { "x-praxia-get-reasons": "ambiguous" });
    },

    async readDocument(rawId) {
      const id = rawId.trim();
      // Forme de clé du contrat (`WorkOrVersionKey`) ; une clé que l'ancienne route ne lit pas (`/`, `.`) y répond 400.
      if (!GetRequestV1.safeParse({ jurisdiction: "FR", ids: [{ id }] }).success) return fail("invalid_request");
      return send(`/v1/document/${encodeURIComponent(id)}`, "GET", null, id, "legal-api-document", DocumentReadResponseV1, true);
    },

    async searchBatch(queries, opts = {}) {
      if (queries.length === 0 || queries.length > NAVIGATION_BATCH_MAX) return fail("invalid_request");
      const items = [];
      for (const q of queries) {
        const one = SearchRequestV1.safeParse({ jurisdiction: "FR", query: q, k: opts.k ?? 8, detail: "d1" });
        if (!one.success) return fail("invalid_request");
        items.push(one.data);
      }
      return send(
        "/v1/search:batch", "POST", JSON.stringify({ queries: items }), items.map((i) => i.query).join("\n"), "legal-api-search-batch",
        SearchBatchResponseV1,
      );
    },

    async citations(rawId, opts) {
      const id = rawId.trim();
      if (!isSendableDocumentId(id, o.served)) return fail("invalid_request");
      const limit = opts.limit ?? 20;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return fail("invalid_request");
      const params = new URLSearchParams({ direction: opts.direction });
      if (opts.types && opts.types.length > 0) {
        if (!opts.types.every((t) => /^[a-z_]{1,40}$/.test(t))) return fail("invalid_request");
        params.set("types", opts.types.join(","));
      }
      params.set("limit", String(limit));
      const res = await send(
        `/v1/document/${encodeURIComponent(id)}/citations?${params.toString()}`, "GET", null, undefined, "legal-api-citations",
        CitationsResponseV1, true,
      );
      // Documents liés rendus par le serveur : le lecteur et l'assistant pourront les ouvrir par leur clé.
      if (res.ok) o.served?.remember(res.data.links.flatMap((l) => ("raw" in l.target ? [] : [l.target.id])));
      return res;
    },
  };
}

/** Message clair pour l'agent (jamais de détail technique ni de secret). */
export function navigationErrorMessage(error: RemoteNavigationError): string {
  switch (error) {
    case "unsupported":
      return "Cette fonction de la bibliothèque juridique en ligne n'est pas encore disponible sur le serveur. Utilise la recherche habituelle (chercher_bibliotheque_juridique) et la lecture d'article, ou signale-le à l'avocat.";
    case "not_ready":
      return "Cette fonction de la bibliothèque juridique en ligne n'est pas encore disponible pour le moment (base en cours de préparation). Utilise la recherche habituelle, ou réponds sans source vérifiée en le signalant à l'avocat.";
    case "not_found":
      return "Document introuvable dans la bibliothèque juridique en ligne. Ne le cite pas de mémoire comme s'il venait de la bibliothèque.";
    default:
      return remoteLegalErrorMessage(error);
  }
}
