import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import type { CaseDocumentManifestEntry } from "./manifest.js";
import {
  normalizedDir,
  readCaseDocumentManifest,
  updateCaseDocumentManifest,
} from "./manifest.js";
import { createIngestionQueue, type IngestionQueue } from "./ingestion-jobs.js";
import { normalizeDocument as defaultNormalizeDocument } from "./document-normalizer.js";
import { blocksFromMarkdown, chunkDocument } from "./document-chunker.js";
import { readTextFileMaybeEncrypted } from "./file-crypto.js";
import { createCaseRetrieval } from "./case-retrieval.js";
import type { EmbeddingClient } from "./embedding-client.js";
import { createVectorIndex } from "./vector-index.js";
import { contextualizeChunks, type ContextualizerLlm } from "./chunk-contextualizer.js";
import { applyCheapContext } from "./cheap-context.js";
import { runVectorBackfill } from "./vector-backfill.js";
import { hasReadableText } from "./readable-text.js";

type NormalizeDocument = typeof defaultNormalizeDocument;

export interface IngestionWorker {
  /** Process all queued documents for a case. Returns count processed. */
  processCase(caseId: string): Promise<number>;
  /**
   * Résout quand le backfill vectoriel de fond en cours s'est terminé. Le
   * backfill est fire-and-forget (il survit volontairement à processCase) : ce
   * point d'attente sert aux tests (teardown déterministe) et à un arrêt propre.
   */
  whenIdle(): Promise<void>;
  /** Signal graceful stop — current document finishes, then no more. */
  stop(): void;
  /**
   * Rejoue le backfill vectoriel pour un dossier — reprise des jobs laissés en
   * `embeddingPending=true` par un crash pendant le backfill fire-and-forget
   * (à appeler au boot pour chaque dossier). No-op sans embeddingClient.
   */
  recoverPendingEmbeddings(caseId: string): Promise<void>;
}

export interface IngestionWorkerOptions {
  dataDir: string;
  embeddingClient?: EmbeddingClient;
  /** LLM local pour le contextual retrieval (actif si PRAXIA_CONTEXTUAL_CHUNKS=1). */
  contextualizerLlm?: ContextualizerLlm;
  normalizeDocument?: NormalizeDocument;
  onProgress?: (caseId: string, documentId: string, status: string, error?: string) => void;
  /**
   * Différer l'embedding vectoriel hors du chemin chaud.
   * true (défaut) : FTS indexé immédiatement, embedding déclenché en fond après
   *   processCase() via runVectorBackfill(). false : comportement original inline.
   */
  deferEmbedding?: boolean;
}

/** Nombre de documents traités en parallèle par lot. */
const MAX_PARALLEL_DOCUMENTS = 2;

export function createIngestionWorker(options: IngestionWorkerOptions): IngestionWorker {
  const rawQueue = createIngestionQueue({ dataDir: options.dataDir });
  // Les jobs (JSONL) et le manifest sont mis à jour en lecture-réécriture du
  // fichier entier : on sérialise ces écritures pour que deux documents en
  // parallèle ne s'écrasent pas mutuellement.
  const queue: IngestionQueue = {
    ...rawQueue,
    updateJob: (caseId, documentId, update) =>
      withWriteLock(() => rawQueue.updateJob(caseId, documentId, update)),
  };
  const normalize = options.normalizeDocument ?? defaultNormalizeDocument;
  // deferEmbedding=true par défaut : le chemin chaud reste FTS-only.
  const deferEmbedding = options.deferEmbedding !== false;
  let stopped = false;
  // Dernier backfill de fond lancé : awaité par whenIdle() (teardown tests / arrêt).
  let backfillInFlight: Promise<void> = Promise.resolve();

  return {
    async processCase(caseId: string): Promise<number> {
      let processed = 0;

      while (!stopped) {
        // Réclamation séquentielle (le JSONL est réécrit en entier), puis
        // traitement d'au plus MAX_PARALLEL_DOCUMENTS documents en parallèle.
        const batch = (await queue.getJobs(caseId))
          .filter((j) => j.status === "queued")
          .slice(0, MAX_PARALLEL_DOCUMENTS);
        if (batch.length === 0) break;

        const outcomes = await Promise.all(
          batch.map(async (job) => {
            try {
              await processOneDocument(caseId, job.documentId, queue, options, normalize, deferEmbedding);
              return true;
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              await queue.updateJob(caseId, job.documentId, {
                status: "failed",
                errorMessage: message,
              });
              await updateManifestEntry(options.dataDir, caseId, job.documentId, {
                status: "failed",
                error: message,
              });
              options.onProgress?.(caseId, job.documentId, "failed", message);
              return false;
            }
          }),
        );
        processed += outcomes.filter(Boolean).length;
      }

      // Déclenche le backfill vectoriel en fond (fire-and-forget) si embedding différé.
      // On conserve la promesse (whenIdle) pour un teardown/arrêt déterministe.
      if (deferEmbedding && options.embeddingClient) {
        backfillInFlight = runVectorBackfill({
          dataDir: options.dataDir,
          caseId,
          queue,
          embeddingClient: options.embeddingClient,
        }).catch(() => {
          // Backfill silencieux : une panne Ollama ne doit jamais remonter.
        });
      }

      return processed;
    },

    whenIdle() {
      return backfillInFlight;
    },

    stop() {
      stopped = true;
    },

    async recoverPendingEmbeddings(caseId: string): Promise<void> {
      if (!options.embeddingClient) return;
      await runVectorBackfill({
        dataDir: options.dataDir,
        caseId,
        queue,
        embeddingClient: options.embeddingClient,
      });
    },
  };
}

async function processOneDocument(
  caseId: string,
  documentId: string,
  queue: IngestionQueue,
  options: IngestionWorkerOptions,
  normalize: NormalizeDocument,
  deferEmbedding: boolean,
): Promise<void> {
  const manifest = await readCaseDocumentManifest(options.dataDir, caseId);
  const entry = manifest.documents.find((d) => d.id === documentId);
  if (!entry) throw new Error("document not in manifest");

  // --- Converting ---
  await queue.updateJob(caseId, documentId, { status: "converting" });
  // Clear any prior failure reason on (re)start.
  await updateManifestEntry(options.dataDir, caseId, documentId, {
    status: "converting",
    error: null,
  });
  options.onProgress?.(caseId, documentId, "converting");

  const outputDir = join(normalizedDir(options.dataDir, caseId), entry.sha256);
  await mkdir(outputDir, { recursive: true });

  const normalized = await normalize({
    originalPath: entry.storedPath,
    normalizedDir: outputDir,
    baseName: entry.sha256,
  });

  await queue.updateJob(caseId, documentId, {
    status: "chunking",
    conversionEngine: normalized.engine,
  });
  await updateManifestEntry(options.dataDir, caseId, documentId, {
    status: "chunking",
    normalizedPath: normalized.markdownPath,
    normalizationEngine: normalized.engine,
    metadataPath: normalized.metadataPath,
  });
  options.onProgress?.(caseId, documentId, "chunking");

  // --- Chunking + Indexing ---
  const markdown = await readTextFileMaybeEncrypted(normalized.markdownPath);
  const blocks = blocksFromMarkdown(entry.sha256, markdown);
  // Sans texte lisible (scan sans OCR utile, fichier vide), seul le titre « # nom »
  // resterait : aucun passage n'est indexé, et la pièce est marquée chunkCount 0.
  let chunks = !hasReadableText(markdown) ? [] : chunkDocument({
    documentId: entry.sha256,
    caseId,
    sourceRootName: entry.sourceRootName,
    sourceRelativePath: entry.sourceRelativePath,
    blocks,
    sha256: entry.sha256,
  });

  // --- Contexte « gratuit » (titre doc + chemin de section, sans LLM) ---
  // Préfixe « [Titre › Section] » sur le texte INDEXÉ seulement (indexText) ;
  // le texte affiché reste intact. Déterministe → le backfill peut reproduire
  // exactement le même indexText via applyCheapContext (pas de flag contextualise).
  chunks = applyCheapContext(entry.originalName, chunks);

  // --- Contextual retrieval (opt-in, OFF par défaut : 1 appel LLM par chunk) ---
  // Préfixe « [Contexte: …] » sur le texte INDEXÉ seulement (indexText) ; le
  // texte affiché reste intact. contextualizeChunks ne throw jamais (échec ou
  // timeout LLM → chunk sans préfixe) : l'ingestion n'est jamais bloquée.
  // Le préfixe gratuit ci-dessus est la BASE ; le LLM affine par-dessus.
  let contextualized = false;
  if (
    process.env.PRAXIA_CONTEXTUAL_CHUNKS === "1" &&
    options.contextualizerLlm &&
    chunks.length > 0
  ) {
    chunks = await contextualizeChunks(options.contextualizerLlm, entry.originalName, chunks);
    contextualized = true;
  }

  await queue.updateJob(caseId, documentId, { status: "indexing" });
  await updateManifestStatus(options.dataDir, caseId, documentId, "indexing");
  options.onProgress?.(caseId, documentId, "indexing");

  if (chunks.length > 0) {
    const retrieval = createCaseRetrieval({ dataDir: options.dataDir });
    try {
      await retrieval.upsertChunks(caseId, chunks);
    } finally {
      retrieval.close();
    }
  }

  // --- Vector embed (optional — BGE-M3 or similar) ---
  // deferEmbedding=true (défaut) : le chemin chaud reste FTS-only ; le backfill
  // vectoriel est déclenché en fond après processCase(). false = comportement
  // original inline (tests, ou Ollama local rapide).
  // EXCEPTION : si les chunks ont été contextualisés, on embed INLINE même en mode
  // différé — le backfill re-dérive les chunks du markdown stocké et perdrait le
  // préfixe « [Contexte: …] » (le texte embeddé ≠ le texte indexé). Cf. test gate ON.
  const embedInline = !deferEmbedding || contextualized;
  let inlineEmbedFailed = false;
  if (embedInline && options.embeddingClient && chunks.length > 0) {
    try {
      const vectorIndex = await createVectorIndex({
        dataDir: options.dataDir,
        embeddingClient: options.embeddingClient,
      });
      await vectorIndex.upsertChunks(chunks);
    } catch (error) {
      // Échec non fatal (FTS5 reste utilisable) MAIS non silencieux : on pose
      // embeddingPending pour que le backfill rattrape les vecteurs manquants —
      // sinon le document reste « indexed » sans jamais être cherchable par vecteur.
      inlineEmbedFailed = true;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(
        `[ingestion] embedding inline échoué pour ${documentId} — repris par le backfill : ${message}`,
      );
    }
  }

  // --- Done ---
  const now = new Date().toISOString();
  const embeddingPending =
    ((!embedInline && !!options.embeddingClient) || inlineEmbedFailed) && chunks.length > 0;
  await queue.updateJob(caseId, documentId, {
    status: "indexed",
    chunkCount: chunks.length,
    indexedAt: now,
    ...(embeddingPending ? { embeddingPending: true } : {}),
  });
  await updateManifestEntry(options.dataDir, caseId, documentId, {
    status: "indexed",
    indexedAt: now,
    error: null,
    chunkCount: chunks.length,
  });
  options.onProgress?.(caseId, documentId, "indexed");
}

async function updateManifestStatus(
  dataDir: string,
  caseId: string,
  documentId: string,
  status: CaseDocumentManifestEntry["status"],
): Promise<void> {
  await updateManifestEntry(dataDir, caseId, documentId, { status });
}

async function updateManifestEntry(
  dataDir: string,
  caseId: string,
  documentId: string,
  updates: Partial<CaseDocumentManifestEntry>,
): Promise<void> {
  await updateCaseDocumentManifest(dataDir, caseId, (manifest) => {
    const idx = manifest.documents.findIndex((d) => d.id === documentId);
    if (idx === -1) return;
    manifest.documents[idx] = { ...manifest.documents[idx]!, ...updates };
  });
}

// Verrou simple (chaîne de promesses) : une seule écriture du fichier de jobs à la fois (le manifeste a son propre verrou par affaire).
let writeChain: Promise<unknown> = Promise.resolve();
function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeChain.then(fn, fn);
  writeChain = run.catch(() => {});
  return run;
}
