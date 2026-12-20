import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  importCaseDocumentsAsync,
} from "../../src/api/v1/praxia/cases/documents.js";
import { createIngestionWorker } from "../../src/api/v1/praxia/cases/ingestion-worker.js";
import { createIngestionQueue } from "../../src/api/v1/praxia/cases/ingestion-jobs.js";
import { runVectorBackfill } from "../../src/api/v1/praxia/cases/vector-backfill.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

// Case search indexes are encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-backfill-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});

describe("runVectorBackfill", () => {
  it("est no-op quand aucun job n'a embeddingPending=true", async () => {
    const dataDir = await tempDir();
    const embeddingClient = {
      embed: vi.fn(() => Promise.resolve([0.1, 0.2, 0.3])),
      embedBatch: vi.fn((texts: string[]) => Promise.resolve(texts.map(() => [0.1, 0.2, 0.3]))),
    };
    const queue = createIngestionQueue({ dataDir });

    await runVectorBackfill({ dataDir, caseId: SAMPLE_CASE.id, queue, embeddingClient, pauseBetweenDocsMs: 0 });

    expect(embeddingClient.embedBatch).not.toHaveBeenCalled();
  });

  it("embed les jobs pending et efface le flag ; un second appel est no-op (idempotent)", async () => {
    const dataDir = await tempDir();
    // Prépare 3 documents en état embeddingPending via l'ingestion FTS
    const files = ["a.txt", "b.txt", "c.txt"];
    const sourcePaths = await Promise.all(
      files.map(async (name) => {
        const p = join(dataDir, name);
        await writeFile(p, `Contenu backfill ${name}`, "utf8");
        return p;
      }),
    );

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths,
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    // Utilise une queue séparée avec deferEmbedding=true mais sans client pour
    // éviter que le fire-and-forget de processCase ne consomme les jobs avant notre
    // appel manuel à runVectorBackfill.
    const workerNoEmbed = createIngestionWorker({ dataDir, deferEmbedding: false });
    await workerNoEmbed.processCase(SAMPLE_CASE.id);

    // Pose manuellement les flags embeddingPending sur les jobs indexés
    const queue = createIngestionQueue({ dataDir });
    const jobs = await queue.getJobs(SAMPLE_CASE.id);
    for (const job of jobs) {
      if (job.status === "indexed") {
        await queue.updateJob(SAMPLE_CASE.id, job.documentId, { embeddingPending: true });
      }
    }

    const pending = await queue.getEmbeddingPendingJobs(SAMPLE_CASE.id);
    expect(pending).toHaveLength(3);

    const embeddingClient = {
      embed: vi.fn(() => Promise.resolve([0.1, 0.2, 0.3])),
      embedBatch: vi.fn((texts: string[]) => Promise.resolve(texts.map(() => [0.1, 0.2, 0.3]))),
    };

    // Premier backfill : doit traiter les 3 docs et effacer les flags
    await runVectorBackfill({ dataDir, caseId: SAMPLE_CASE.id, queue, embeddingClient, pauseBetweenDocsMs: 0 });

    // embedBatch a été appelé (au moins une fois pour les 3 docs)
    expect(embeddingClient.embedBatch).toHaveBeenCalled();

    // Le flag doit être effacé pour tous
    const pendingAfter = await queue.getEmbeddingPendingJobs(SAMPLE_CASE.id);
    expect(pendingAfter).toHaveLength(0);

    // Second appel = no-op (idempotent)
    const callsBefore = vi.mocked(embeddingClient.embedBatch).mock.calls.length;
    await runVectorBackfill({ dataDir, caseId: SAMPLE_CASE.id, queue, embeddingClient, pauseBetweenDocsMs: 0 });
    expect(vi.mocked(embeddingClient.embedBatch).mock.calls.length).toBe(callsBefore);
  });
});
