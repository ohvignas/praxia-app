/**
 * Backfill vectoriel de fond : lit les jobs dont embeddingPending=true,
 * reconstruit les chunks depuis le markdown (chemin déjà chiffrable, lu via
 * readTextFileMaybeEncrypted), les embed par lots et marque embeddingPending=false.
 *
 * Conçu pour être lancé en fire-and-forget après processCase() :
 *   void runVectorBackfill({ ... }).catch(() => {})
 *
 * Idempotent : un second appel sur les mêmes jobs est no-op (ils ne sont plus
 * dans l'état embeddingPending=true).
 */
import type { IngestionQueue } from "./ingestion-jobs.js";
import type { EmbeddingClient } from "./embedding-client.js";
import { readCaseDocumentManifest } from "./manifest.js";
import { blocksFromMarkdown, chunkDocument } from "./document-chunker.js";
import { readTextFileMaybeEncrypted } from "./file-crypto.js";
import { createVectorIndex } from "./vector-index.js";
import { applyCheapContext } from "./cheap-context.js";

export interface VectorBackfillOptions {
  dataDir: string;
  caseId: string;
  queue: IngestionQueue;
  embeddingClient: EmbeddingClient;
  /** Pause entre deux batches de documents (ms). Défaut : 50. */
  pauseBetweenDocsMs?: number;
}

/**
 * Passe unique sur les documents dont embeddingPending=true.
 * Reconstruit les chunks depuis le markdown, les embed, met à jour l'index,
 * puis efface le flag embeddingPending.
 */
export async function runVectorBackfill(options: VectorBackfillOptions): Promise<void> {
  const { dataDir, caseId, queue, embeddingClient } = options;
  const pauseMs = options.pauseBetweenDocsMs ?? 50;

  const pendingJobs = await queue.getEmbeddingPendingJobs(caseId);
  if (pendingJobs.length === 0) return;

  const manifest = await readCaseDocumentManifest(dataDir, caseId);

  for (const job of pendingJobs) {
    try {
      const entry = manifest.documents.find((d) => d.id === job.documentId);
      if (!entry || !entry.normalizedPath) continue;

      const markdown = await readTextFileMaybeEncrypted(entry.normalizedPath);
      const blocks = blocksFromMarkdown(entry.sha256, markdown);
      // Applique le même préfixe gratuit que l'ingestion pour que le texte embeddé
      // soit identique au texte indexé en FTS (cohérence retrieval hybride).
      const chunks = applyCheapContext(
        entry.originalName,
        chunkDocument({
          documentId: entry.sha256,
          caseId,
          sourceRootName: entry.sourceRootName,
          sourceRelativePath: entry.sourceRelativePath,
          blocks,
          sha256: entry.sha256,
        }),
      );

      if (chunks.length > 0) {
        const vectorIndex = await createVectorIndex({ dataDir, embeddingClient });
        await vectorIndex.upsertChunks(chunks);
      }

      // Marque le job comme embeddé : efface le flag.
      await queue.updateJob(caseId, job.documentId, { embeddingPending: false });
    } catch {
      // Non-fatal : une panne Ollama ne doit pas bloquer les autres docs ni remonter.
    }

    if (pauseMs > 0) {
      await new Promise<void>((r) => setTimeout(r, pauseMs));
    }
  }
}
