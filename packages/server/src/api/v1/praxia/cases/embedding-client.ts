// Ollama embedding client for BGE-M3 vector search.

export interface EmbeddingClient {
  /** Embed a single text. Returns float64 vector. */
  embed(text: string): Promise<number[]>;
  /** Batch embed multiple texts. Default impl calls embed() per text. */
  embedBatch(texts: string[]): Promise<number[][]>;
}

export interface OllamaEmbeddingOptions {
  baseUrl: string;
  model: string;
}

// Lots MODESTES : la qualité des embeddings bge-m3 se dégrade sur les très gros
// lots (ollama#6262) et 16 garde la latence par requête raisonnable.
const BATCH_SIZE = 16;
// 2 lots en vol, couplé à OLLAMA_NUM_PARALLEL=2 côté serveur Ollama : au-delà,
// les requêtes se re-sérialisent côté serveur et ne font qu'occuper des sockets.
const BATCH_CONCURRENCY = 2;

/** Valide qu'un vecteur d'embedding est non vide et purement numérique (sinon corruption silencieuse). */
function assertVector(vec: unknown, context: string): number[] {
  if (
    !Array.isArray(vec) ||
    vec.length === 0 ||
    !vec.every((n) => typeof n === "number" && Number.isFinite(n))
  ) {
    throw new Error(`Ollama embedding invalide (${context}) : vecteur vide ou non numérique`);
  }
  return vec as number[];
}

/** Tentatives au-delà de la première (erreur réseau / 5xx transitoire). */
const FETCH_RETRIES = 2;
/** Timeout par requête (AbortController) : évite un hang infini sur un Ollama muet. */
const FETCH_TIMEOUT_MS = 30_000;

/**
 * POST JSON avec timeout (AbortController) + retry borné sur erreur réseau ou 5xx.
 * 404 / 4xx ne sont JAMAIS retentés (définitifs — ex. route absente → fallback legacy).
 */
async function postJsonWithRetry(url: string, body: unknown): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status >= 500 && attempt < FETCH_RETRIES) continue; // 5xx transitoire → retry
      return res;
    } catch (err) {
      clearTimeout(timer);
      if (attempt >= FETCH_RETRIES) throw err instanceof Error ? err : new Error(String(err));
    }
  }
}

export function createOllamaEmbeddingClient(options: OllamaEmbeddingOptions): EmbeddingClient {
  const base = options.baseUrl.replace(/\/+$/, "");
  const legacyUrl = `${base}/api/embeddings`;
  const batchUrl = `${base}/api/embed`;
  // Vieux serveur Ollama sans /api/embed : mémorisé après le premier 404 pour ne
  // pas payer une tentative par lot.
  let batchUnsupported = false;

  async function embed(text: string): Promise<number[]> {
    const res = await postJsonWithRetry(legacyUrl, { model: options.model, prompt: text });
    if (!res.ok) {
      throw new Error(`Ollama embedding failed: ${res.status} ${res.statusText}`);
    }
    const data = (await res.json()) as { embedding?: unknown };
    return assertVector(data.embedding, "api/embeddings");
  }

  /** Un lot → UNE requête /api/embed (input tableau). null si le serveur ne connaît pas la route. */
  async function embedChunk(texts: string[]): Promise<number[][] | null> {
    const res = await postJsonWithRetry(batchUrl, { model: options.model, input: texts });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Ollama embedding failed: ${res.status} ${res.statusText}`);
    }
    const data = (await res.json()) as { embeddings?: unknown };
    if (!Array.isArray(data.embeddings) || data.embeddings.length !== texts.length) {
      const got = Array.isArray(data.embeddings) ? data.embeddings.length : "aucun";
      throw new Error(`Ollama embedding invalide (api/embed) : ${got} vecteurs pour ${texts.length} textes`);
    }
    return data.embeddings.map((v, i) => assertVector(v, `api/embed[${i}]`));
  }

  /** Fallback legacy : pool borné par texte (ordre préservé). */
  async function embedBatchLegacy(texts: string[], results: number[][], offset: number): Promise<void> {
    let next = 0;
    async function worker(): Promise<void> {
      while (next < texts.length) {
        const i = next;
        next += 1;
        results[offset + i] = await embed(texts[i]!);
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, texts.length) }, () => worker()));
  }

  return {
    embed,
    async embedBatch(texts: string[]): Promise<number[][]> {
      if (texts.length === 0) return [];
      const results: number[][] = new Array<number[]>(texts.length);

      // Découpe en lots ; chaque lot = UNE requête HTTP (l'optimisation n°1 :
      // une requête PAR CHUNK multipliait les aller-retours par centaines).
      const chunks: Array<{ offset: number; texts: string[] }> = [];
      for (let i = 0; i < texts.length; i += BATCH_SIZE) {
        chunks.push({ offset: i, texts: texts.slice(i, i + BATCH_SIZE) });
      }

      let next = 0;
      async function worker(): Promise<void> {
        while (next < chunks.length) {
          const chunk = chunks[next]!;
          next += 1;
          if (batchUnsupported) {
            await embedBatchLegacy(chunk.texts, results, chunk.offset);
            continue;
          }
          const embeddings = await embedChunk(chunk.texts);
          if (embeddings === null) {
            batchUnsupported = true;
            await embedBatchLegacy(chunk.texts, results, chunk.offset);
            continue;
          }
          for (let j = 0; j < embeddings.length; j += 1) {
            results[chunk.offset + j] = embeddings[j]!;
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(BATCH_CONCURRENCY, chunks.length) }, () => worker()));
      return results;
    },
  };
}
