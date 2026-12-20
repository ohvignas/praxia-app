import type { PraxiaDocumentChunk, PraxiaEvidenceHit } from "./document-model.js";
import { openCaseSearchIndex, type CaseSearchIndex } from "./case-search-index.js";
import { resolveIndexEncryptionKey } from "./encrypted-index-db.js";
import { type CaseVectorRetriever, createNullVectorRetriever, reciprocalRankFusion } from "./vector-retrieval.js";
import type { CaseReranker } from "./case-reranker.js";

// Hybrid retrieval pulls a WIDE candidate set, then the cross-encoder reranker
// narrows it to the final top-`limit` — recall from the fast retrievers,
// precision from the reranker.
const RERANK_CANDIDATES = 24;

/**
 * Taille de l'extrait renvoyé pour une pièce (en caractères). Un extrait trop
 * court (ancien snippet FTS de 32 jetons) coupait la liste des faits en plein
 * milieu : le modèle ne voyait que le premier. Même règle pour FTS et vecteurs.
 */
export const PIECE_EXCERPT_CHARS = 1500;

export interface CaseRetrieval {
  upsertChunks(caseId: string, chunks: PraxiaDocumentChunk[]): Promise<void>;
  removeDocument(caseId: string, documentId: string): Promise<void>;
  search(args: { caseId: string; query: string; limit: number }): Promise<PraxiaEvidenceHit[]>;
  close(): void;
}

export function createCaseRetrieval(options: {
  dataDir: string;
  /** Clé SQLCipher 32 octets ; défaut = PRAXIA_DB_KEY (câblage explicite : tâche 1.3). */
  key?: Buffer;
  vectorRetriever?: CaseVectorRetriever;
  reranker?: CaseReranker;
}): CaseRetrieval {
  let indexPromise: Promise<CaseSearchIndex> | null = null;
  const vectorRetriever = options.vectorRetriever ?? createNullVectorRetriever();
  const reranker = options.reranker;

  // Une panne au moment de la requête (Ollama coupé, modèle ONNX absent…) ne
  // doit JAMAIS faire échouer la recherche : repli silencieux sur FTS5/fusion,
  // avec un seul warn par étage pour ne pas spammer les logs.
  const warnedStages = new Set<string>();
  function warnOnce(stage: string, err: unknown) {
    if (warnedStages.has(stage)) return;
    warnedStages.add(stage);
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[case-retrieval] ${stage} en échec — repli sur la fusion FTS5/RRF : ${message}`);
  }

  function getIndex(): Promise<CaseSearchIndex> {
    if (!indexPromise) {
      indexPromise = openCaseSearchIndex(options.dataDir, resolveIndexEncryptionKey(options.key));
    }
    return indexPromise;
  }

  return {
    async upsertChunks(caseId: string, chunks: PraxiaDocumentChunk[]) {
      const index = await getIndex();
      index.upsertChunks(chunks.map((c) => ({ ...c, caseId })));
      await vectorRetriever.upsertChunks(chunks);
    },

    async removeDocument(_caseId: string, documentId: string) {
      const index = await getIndex();
      index.removeByDocument(documentId);
    },

    async search(args: { caseId: string; query: string; limit: number }): Promise<PraxiaEvidenceHit[]> {
      const index = await getIndex();
      // Pull a wide candidate set when a reranker is present (recall), then let
      // the cross-encoder pick the precise top-`limit`.
      const candidateN = reranker ? Math.max(args.limit, RERANK_CANDIDATES) : args.limit;

      const ftsRows = index.search(args.caseId, args.query, candidateN);
      const ftsHits: PraxiaEvidenceHit[] = ftsRows.map((row) => ({
        chunkId: row.id,
        caseId: args.caseId,
        documentId: row.document_id,
        sourceLabel: sourceLabel(row.source_root_name, row.source_relative_path),
        pageRange: formatPageRange(row.page_start, row.page_end),
        headingPath: parseHeadingPath(row.heading_path_json),
        snippet: row.text.slice(0, PIECE_EXCERPT_CHARS),
        score: Math.abs(row.rank),
        retrievalMode: "fts5",
      }));

      const vectorHits = await vectorRetriever.search({ ...args, limit: candidateN }).catch((err: unknown) => {
        warnOnce("vector retriever", err);
        return [] as PraxiaEvidenceHit[];
      });
      const fusedRaw = vectorHits.length === 0
        ? ftsHits
        : reciprocalRankFusion(ftsHits, vectorHits);
      // Défense en profondeur cross-case : écarter tout hit tagué d'un AUTRE dossier.
      // Les retrievers filtrent déjà par case_id en SQL ; ceci protège d'une
      // régression ou d'un retriever vectoriel externe mal câblé. Un hit sans
      // caseId (fakes de test, hits "fact") passe — la garde ne vise que les mistags.
      const fused = fusedRaw.filter((h) => h.caseId === undefined || h.caseId === args.caseId);

      if (reranker && fused.length > 1) {
        try {
          return await reranker.rerank(args.query, fused.slice(0, candidateN), args.limit);
        } catch (err) {
          warnOnce("reranker", err);
        }
      }
      return fused.slice(0, args.limit);
    },

    close() {
      if (indexPromise) {
        indexPromise.then((idx) => idx.close()).catch(() => {});
        indexPromise = null;
      }
    },
  };
}

function sourceLabel(rootName: string, relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, "/");
  if (rootName === normalized) return rootName;
  return `${rootName}/${normalized}`;
}

function formatPageRange(start: number | null, end: number | null): string | null {
  if (start === null) return null;
  if (end === null || end === start) return `p. ${start}`;
  return `pp. ${start}-${end}`;
}

function parseHeadingPath(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
}
