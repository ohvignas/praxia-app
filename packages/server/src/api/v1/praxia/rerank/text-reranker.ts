// Reranker cross-encoder générique (qualité de récupération premium).
//
// Cœur partagé entre la recherche dossier (case-reranker) et la recherche
// bibliothèque juridique : chaque paire (query, passage) est scorée jointement
// par un cross-encoder — bien plus précis que les signaux bi-encoder/mots-clés
// qui ont produit la liste de candidats. 100 % local (onnxruntime via
// transformers.js) ; le modèle est téléchargé une fois puis mis en cache.
//
// Le modèle (lourd) est un singleton de module : toutes les instances créées
// par `createTextReranker()` partagent le MÊME chargement (un seul en mémoire,
// dossiers + bibliothèque confondus).
//
// Contrat d'échec : `rank()` REJETTE si le modèle est indisponible ; chaque
// appelant replie sur son ordre amont (RRF côté dossiers, BM25 côté
// bibliothèque).

import { join } from "node:path";

export interface TextRerankCandidate {
  id: string;
  text: string;
}

export interface TextReranker {
  /** Score chaque candidat contre la requête ; retourne (id, score) triés par score décroissant. */
  rank(
    query: string,
    candidates: TextRerankCandidate[],
  ): Promise<Array<{ id: string; score: number }>>;
}

const RERANKER_MODEL = process.env.PRAXIA_RERANKER_MODEL?.trim() || "Xenova/bge-reranker-base";

// Singleton paresseux (tokenizer + modèle). Lourd — chargé une seule fois.
interface Loaded {
  tokenizer: (q: string[], opts: Record<string, unknown>) => unknown;
  model: (inputs: unknown) => Promise<{ logits: { sigmoid: () => { tolist: () => number[][] } } }>;
}
let loadedPromise: Promise<Loaded> | null = null;

async function getModel(): Promise<Loaded> {
  if (!loadedPromise) {
    loadedPromise = (async () => {
      const transformers = await import("@huggingface/transformers");
      const { AutoTokenizer, AutoModelForSequenceClassification } = transformers;
      // Cache modèle épinglé sous le dataRoot Praxia : sans ça transformers.js
      // écrit `./.cache` relatif au cwd — fragile dans l'app packagée (cwd non
      // garanti, re-téléchargement à chaque boot). Offline-first.
      const dataDir = process.env.PRAXIA_DATA_DIR?.trim();
      if (dataDir) {
        transformers.env.cacheDir = join(dataDir, "models", "transformers-cache");
      }
      const [tokenizer, model] = await Promise.all([
        AutoTokenizer.from_pretrained(RERANKER_MODEL),
        AutoModelForSequenceClassification.from_pretrained(RERANKER_MODEL),
      ]);
      return {
        tokenizer: tokenizer as unknown as Loaded["tokenizer"],
        model: model as unknown as Loaded["model"],
      };
    })().catch((err: unknown) => {
      loadedPromise = null; // allow retry after a transient load failure
      throw err;
    });
  }
  return loadedPromise;
}

export function createTextReranker(): TextReranker {
  return {
    async rank(
      query: string,
      candidates: TextRerankCandidate[],
    ): Promise<Array<{ id: string; score: number }>> {
      if (candidates.length === 0) return [];
      const { tokenizer, model } = await getModel();
      const passages = candidates.map((candidate) => candidate.text);
      const queries: string[] = Array.from({ length: passages.length }, () => query);
      const inputs = tokenizer(queries, {
        text_pair: passages,
        padding: true,
        truncation: true,
      });
      const { logits } = await model(inputs);
      const scores = logits.sigmoid().tolist().map((row) => row[0] ?? 0);
      return candidates
        .map((candidate, i) => ({ id: candidate.id, score: scores[i] ?? 0 }))
        .sort((a, b) => b.score - a.score);
    },
  };
}
