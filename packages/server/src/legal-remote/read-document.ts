// Lecture d'un article entier sur le serveur juridique : `GET /v1/document/:id` (contrat v1).
//
// - L'id est validé AVANT tout envoi : forme stricte d'identifiant officiel (LEGIARTI + 12 chiffres,
//   préfixes connus seulement), ou clé rendue plus tôt par le serveur lui-même : aucun texte libre, donc
//   aucune donnée du dossier, ne peut partir dans l'URL (« Dupont_Jean_licencie » est refusé sans appel réseau).
// - Pare-feu sortant ciblé : seul l'hôte configuré du serveur juridique est autorisé.
// - Le jeton n'apparaît que dans l'en-tête `Authorization` ; ne lève jamais.
import { decide } from "@praxia/outbound-firewall";
import { DocumentIdV1, DocumentReadResponseV1 } from "@praxia/legal-api-contract";
import { busyRetryMs, defaultSleep, errorForMissingToken, errorForStatus, type RemoteLegalError, retryAfterSeconds } from "./client";
import type { LegalApiConfig } from "./config";
import type { ServedKeys } from "./served-keys";

export type RemoteDocumentError = RemoteLegalError | "not_found";

/**
 * Formes d'id acceptées côté client (plus strictes que `DocumentIdV1` du serveur) : id de l'index LEGI
 * (`dila-legi-LEGIARTI…`, morceau `-0001`, ou `LEGIARTI…` seul) et clé de version des bases serveur
 * (`legi:LEGIARTI…`, telle que produite par `pack-row-adapters.ts` : sans date).
 */
const LEGI_INDEX_ID_RE = /^(?:dila-legi-)?LEGIARTI\d{12}$/;
const LEGI_CHUNK_ID_RE = /^dila-legi-LEGIARTI\d{12}-\d{4}$/;
const SERVER_VERSION_KEY_RE = /^legi:LEGIARTI\d{12}$/;

export function isClientArticleId(id: string): boolean {
  return LEGI_INDEX_ID_RE.test(id) || LEGI_CHUNK_ID_RE.test(id) || SERVER_VERSION_KEY_RE.test(id);
}

/**
 * Clés de version publiées des articles KALI et des décisions (telles que produites par le constructeur des bases
 * serveur : `pack-row-adapters.ts`, `dila/juri.ts`, `judilibre-upstream.ts`). Formes strictes : un identifiant
 * officiel DILA ou un identifiant Judilibre (24 hexadécimaux), jamais un texte libre ni un numéro de pourvoi.
 */
const KALI_VERSION_KEY_RE = /^kali:KALIARTI\d{12}$/;
const DILA_DECISION_KEY_RE = /^(?:lf-constit|constit|jade|capp|inca|juri|cass):(?:CONSTEXT|CETATEXT|JURITEXT)\d{12}$/;
const JUDILIBRE_KEY_RE = /^judilibre(?:-(?:cc|ca|tj|tcom))?:[0-9a-f]{24}$/;
/**
 * Autres fonds DILA servis ou prévus (`dila/cnil.ts`, `dila/dole.ts`, `dila/jorf.ts`, `dila/acco.ts`) : même règle, un
 * identifiant officiel à 12 chiffres. Les clés dont le corps n'est pas un tel identifiant (`ja:` porte un numéro de
 * requête, `boi:`, `qe:`, `insee:`…) ne partent que si le serveur les a rendues (`served-keys.ts`).
 */
const DILA_TEXT_KEY_RE = /^(?:cnil:CNILTEXT|dole:JORFDOLE|jorf:JORF(?:ARTI|TEXT)|acco:ACCOTEXT)\d{12}$/;

/** Identifiant lisible côté client sans avoir été rendu par le serveur : article (LEGI, KALI), décision publiée, texte DILA. */
export function isClientDocumentId(id: string): boolean {
  return (
    isClientArticleId(id) || KALI_VERSION_KEY_RE.test(id) || DILA_DECISION_KEY_RE.test(id) || JUDILIBRE_KEY_RE.test(id) || DILA_TEXT_KEY_RE.test(id)
  );
}

/**
 * Identifiant qui peut partir vers `GET /v1/document/:id` : forme stricte (`isClientDocumentId`), ou clé rendue plus tôt par
 * le serveur (`served`) qui respecte la forme du contrat (`DocumentIdV1`). Rien d'autre ne part.
 */
export function isSendableDocumentId(id: string, served?: ServedKeys): boolean {
  return isClientDocumentId(id) || (served !== undefined && served.has(id) && DocumentIdV1.safeParse(id).success);
}

export type RemoteDocumentResult =
  | { ok: true; data: DocumentReadResponseV1 }
  /** `retryAfterSec` : délai annoncé par le serveur juridique sur un 429 (quota), à dire à l'avocat. */
  | { ok: false; error: RemoteDocumentError; retryAfterSec?: number };

export interface RemoteDocumentReaderOptions {
  config: LegalApiConfig;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Attente avant un nouvel essai (tests : injectable). */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Clés rendues par le serveur : seules clés sans forme stricte qui peuvent partir (`ja:`, `boi:`, `qe:`…). */
  served?: ServedKeys;
}

export function createRemoteDocumentReader(o: RemoteDocumentReaderOptions): (id: string) => Promise<RemoteDocumentResult> {
  const { config } = o;
  const fetchImpl = o.fetchImpl ?? fetch;
  const timeoutMs = o.timeoutMs ?? 15_000;
  const sleep = o.sleep ?? defaultSleep;
  const now = o.now ?? Date.now;

  /** En-têtes ET corps (réponse 2xx) lus sous le même délai : un corps qui ne finit jamais ⇒ `timeout`. */
  async function get(url: string, token: string, budgetMs: number): Promise<{ res: Response; json: unknown } | RemoteLegalError> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), budgetMs);
    try {
      const res = await fetchImpl(url, {
        method: "GET",
        headers: { accept: "application/json", authorization: `Bearer ${token}` },
        signal: controller.signal,
        redirect: "error",
      });
      if (!res.ok) {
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

  return async (rawId) => {
    const id = rawId.trim();
    if (!isSendableDocumentId(id, o.served)) return { ok: false, error: "invalid_request" };
    const url = `${config.baseUrl}/v1/document/${encodeURIComponent(id)}`;
    const verdict = decide(
      { url, method: "GET", source: "legal-api-document" },
      { whitelist: [config.host], scanPii: true, allowLoopback: false },
    );
    if (verdict.decision !== "allow") return { ok: false, error: "blocked_by_firewall" };

    const begun = now();
    let busyRetried = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await config.token.get();
      if (!token) return { ok: false, error: errorForMissingToken(config.token.refusal?.() ?? null) };
      // Après une attente « serveur occupé », le nouvel essai n'a que le reste du délai total.
      const got = await get(url, token, busyRetried ? Math.max(1, timeoutMs - (now() - begun)) : timeoutMs);
      if (typeof got === "string") return { ok: false, error: got };
      const { res, json } = got;
      if (res.status === 401 && attempt === 0) {
        config.token.invalidate();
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
      if (res.status === 404) return { ok: false, error: "not_found" };
      if (res.status === 429) {
        const retryAfterSec = retryAfterSeconds(res);
        return { ok: false, error: "rate_limited", ...(retryAfterSec !== undefined ? { retryAfterSec } : {}) };
      }
      if (!res.ok) return { ok: false, error: errorForStatus(res.status) };
      const parsed = DocumentReadResponseV1.safeParse(json);
      if (!parsed.success) return { ok: false, error: "invalid_response" };
      return { ok: true, data: parsed.data };
    }
    return { ok: false, error: "unauthorized" };
  };
}
