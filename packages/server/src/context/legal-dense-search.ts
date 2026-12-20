import {
  legalVectorSearch,
  reciprocalRankFusion,
  buildHydePrompt,
  sanitizeHydeOutput,
  shouldUseHyde,
  type DenseHit,
} from "@praxia/legal-knowledge";

import { resolveChatModelId } from "../api/v1/praxia/agent/resolve-model.js";
import { createOllamaEmbeddingClient } from "../api/v1/praxia/cases/embedding-client.js";
import { createQueryEmbeddingCache } from "../api/v1/praxia/cases/query-embedding-cache.js";
import { localOllamaBaseUrl } from "../llm/loopback-url.js";

/**
 * Construit le callback `denseSearch` injecté dans searchLegalPack. Sans extension
 * vec0 bundlée (PRAXIA_SQLITE_VEC_PATH non posé par le desktop) → `undefined` →
 * FTS-only. L'embed bge-m3 est caché en LRU (les recherches répètent souvent les
 * mêmes termes). Toute panne (Ollama down, pack absent) est absorbée DANS
 * legalVectorSearch (renvoie []) → jamais d'exception ici.
 *
 * HyDE (opt-in `PRAXIA_HYDE=1`) : avant l'embed, un LLM génère un FAUX article au
 * style des textes officiels et on embedde requête+pseudo-doc (query2doc) — corrige
 * le « vocabulary mismatch » où la requête du user ne ressemble pas au texte de
 * l'article (« congés payés acquisition » vs « congé de deux jours et demi par
 * mois »). FAIL-SAFE total : LLM absent/lent/HS → on retombe sur la requête brute.
 */
export function createLegalDenseSearch(
  env: NodeJS.ProcessEnv,
): ((args: { sqlitePath: string; query: string; k: number }) => Promise<DenseHit[]>) | undefined {
  const vecPath = env.PRAXIA_SQLITE_VEC_PATH?.trim();
  if (!vecPath) return undefined;

  const ollamaUrl = localOllamaBaseUrl(env);
  const embedModel = env.OLLAMA_EMBED_MODEL?.trim() || "bge-m3";
  const client = createOllamaEmbeddingClient({ baseUrl: ollamaUrl, model: embedModel });
  const cachedEmbed = createQueryEmbeddingCache((q) => client.embed(q));

  const hyde = env.PRAXIA_HYDE?.trim() === "1" ? createHydeExpander(ollamaUrl, env) : null;

  const denseFor = (sqlitePath: string, query: string, k: number): Promise<DenseHit[]> =>
    legalVectorSearch({
      sqlitePath,
      query,
      k,
      deps: { embedQuery: cachedEmbed, vecExtensionPath: vecPath },
    });

  return async (args) => {
    const rawHits = await denseFor(args.sqlitePath, args.query, args.k);
    if (!hyde) return rawHits;

    // HyDE : on cherche AUSSI avec un FAUX article (vocabulaire d'article → matche
    // les vrais articles, corrige le vocabulary mismatch). On FUSIONNE (RRF) les deux
    // classements : les cas faciles gardent leur rang via la requête brute, les cas
    // durs (recall) sont rattrapés par le pseudo-doc. Pseudo-doc absent → requête seule.
    const pseudoDoc = await hyde(args.query);
    if (pseudoDoc.length === 0) return rawHits;
    const hydeHits = await denseFor(args.sqlitePath, pseudoDoc, args.k);
    if (hydeHits.length === 0) return rawHits;

    const fused = reciprocalRankFusion<number>(
      [rawHits.map((h) => h.rowid), hydeHits.map((h) => h.rowid)],
      (rowid) => String(rowid),
      60,
    );
    const distanceByRowid = new Map<number, number>();
    for (const h of rawHits) distanceByRowid.set(h.rowid, h.distance);
    for (const h of hydeHits) if (!distanceByRowid.has(h.rowid)) distanceByRowid.set(h.rowid, h.distance);
    return fused
      .slice(0, args.k)
      .map((f) => ({ rowid: f.item, distance: distanceByRowid.get(f.item) ?? 0 }));
  };
}

/**
 * Fabrique l'expanseur HyDE : pour une requête éligible, appelle le LLM local
 * (Ollama /api/generate, déterministe temp 0) et renvoie un PSEUDO-ARTICLE nettoyé
 * (style texte officiel) — destiné à une 2e recherche dense fusionnée à la requête
 * brute. Renvoie "" si la requête est triviale, le LLM échoue/est lent/absent, ou la
 * sortie est inexploitable (jamais d'exception propagée → fail-safe).
 */
function createHydeExpander(
  ollamaUrl: string,
  env: NodeJS.ProcessEnv,
): (query: string) => Promise<string> {
  const model = env.PRAXIA_HYDE_MODEL?.trim() || resolveChatModelId(env);
  const timeoutMs = Number.parseInt(env.PRAXIA_HYDE_TIMEOUT_MS?.trim() || "", 10) || 8000;
  const cache = new Map<string, string>();

  return async (query) => {
    if (!shouldUseHyde(query)) return "";
    const cached = cache.get(query);
    if (cached !== undefined) return cached;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${ollamaUrl}/api/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          prompt: buildHydePrompt(query),
          stream: false,
          think: false,
          options: { temperature: 0, num_predict: 200 },
        }),
        signal: controller.signal,
      });
      if (!res.ok) return "";
      const body = (await res.json()) as { response?: string };
      const pseudoDoc = sanitizeHydeOutput(body.response ?? "");
      cache.set(query, pseudoDoc);
      return pseudoDoc;
    } catch {
      return ""; // LLM down/lent/absent → fail-safe (requête brute seule)
    } finally {
      clearTimeout(timer);
    }
  };
}
