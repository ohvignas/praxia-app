import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  getCaseDocumentContent,
  importCaseDocumentsAsync,
  listCaseDocuments,
  retryCaseDocument,
} from "../../src/api/v1/praxia/cases/documents.js";
import { readTextFileMaybeEncrypted } from "../../src/api/v1/praxia/cases/file-crypto.js";
import { createIngestionWorker } from "../../src/api/v1/praxia/cases/ingestion-worker.js";
import { createIngestionQueue } from "../../src/api/v1/praxia/cases/ingestion-jobs.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

// Stub du backfill vectoriel pour les tests qui vérifient le comportement du worker
// sans déclencher le fire-and-forget (évite les races inter-tests).
vi.mock("../../src/api/v1/praxia/cases/vector-backfill.js", () => ({
  runVectorBackfill: vi.fn().mockResolvedValue(undefined),
}));

// Case search indexes are encrypted at rest with PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-ingestion-worker-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  const { rm } = await import("node:fs/promises");
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});

describe("importCaseDocumentsAsync", () => {
  it("copies originals and returns entries with status 'queued'", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Contenu important", "utf8");

    const result = await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      case_id: SAMPLE_CASE.id,
      name: "piece.txt",
      status: "queued",
    });
    expect(result.data[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("enqueues ingestion jobs for each new document", async () => {
    const dataDir = await tempDir();
    const first = join(dataDir, "a.txt");
    const second = join(dataDir, "b.txt");
    await writeFile(first, "Premier", "utf8");
    await writeFile(second, "Deuxième", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [first, second],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const queue = createIngestionQueue({ dataDir });
    const jobs = await queue.getJobs(SAMPLE_CASE.id);
    expect(jobs).toHaveLength(2);
    expect(jobs.every((j) => j.status === "queued")).toBe(true);
  });

  it("skips duplicate documents without re-enqueueing", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Doublon async", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    const secondResult = await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    expect(secondResult.data).toHaveLength(1);
    const queue = createIngestionQueue({ dataDir });
    const jobs = await queue.getJobs(SAMPLE_CASE.id);
    expect(jobs).toHaveLength(1);
  });
});

describe("ingestion worker", () => {
  it("retry d'une pièce indexée sans aperçu : une seule ligne de job, retraitée puis terminée", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Contenu pour indexation", "utf8");
    const base = { caseId: SAMPLE_CASE.id, cabinetId: "cab-1", dataDir, cases: makePraxiaCtx().cases };

    const imported = await importCaseDocumentsAsync({ ...base, sourcePaths: [sourcePath] });
    const sha = imported.data[0]!.id;
    const worker = createIngestionWorker({ dataDir });
    await worker.processCase(SAMPLE_CASE.id);

    // Aperçu perdu : le sidecar disparaît.
    const { rm } = await import("node:fs/promises");
    const manifest = await (await import("../../src/api/v1/praxia/cases/manifest.js")).readCaseDocumentManifest(
      dataDir,
      SAMPLE_CASE.id,
    );
    await rm(manifest.documents[0]!.normalizedPath!, { force: true });

    const queue = createIngestionQueue({ dataDir });
    expect(await retryCaseDocument({ ...base, documentId: sha })).toEqual({ requeued: true });
    const rows = (await queue.getJobs(SAMPLE_CASE.id)).filter((j) => j.documentId === sha);
    // Fichier brut : une seule ligne pour ce document (readJobs masquerait un doublon).
    const raw = await readTextFileMaybeEncrypted(
      join(dataDir, "case-documents", SAMPLE_CASE.id, "ingestion-jobs.jsonl"),
    );
    expect(raw.split("\n").filter((l) => l.includes(sha))).toHaveLength(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("queued");

    // processCase doit se terminer (borné) et ré-indexer la pièce.
    const processed = await Promise.race([
      worker.processCase(SAMPLE_CASE.id),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("processCase ne termine pas")), 15_000)),
    ]);
    expect(processed).toBe(1);
    const after = (await queue.getJobs(SAMPLE_CASE.id)).filter((j) => j.documentId === sha);
    expect(after).toHaveLength(1);
    expect(after[0]!.status).toBe("indexed");
    expect((await getCaseDocumentContent({ ...base, documentId: sha })).content).toContain("Contenu pour indexation");
  });

  it("processes queued documents to indexed status", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Contenu pour indexation", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const worker = createIngestionWorker({ dataDir });
    const processed = await worker.processCase(SAMPLE_CASE.id);
    expect(processed).toBe(1);

    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0]?.status).toBe("indexed");
    expect(listed.data[0]?.normalized_path).toBeTruthy();
    expect(listed.data[0]?.normalization_engine).toBeTruthy();
  });

  it("pièce sans texte lisible : indexée avec chunk_count 0 (≠ pièce lisible)", async () => {
    const dataDir = await tempDir();
    const empty = join(dataDir, "scan.txt");
    const full = join(dataDir, "lettre.txt");
    await writeFile(empty, "   ", "utf8");
    await writeFile(full, "Lettre de licenciement du 2 mars.", "utf8");
    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [empty, full],
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    await createIngestionWorker({ dataDir }).processCase(SAMPLE_CASE.id);
    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    const byName = Object.fromEntries(listed.data.map((d) => [d.name, d]));
    expect(byName["scan.txt"]).toMatchObject({ status: "indexed", chunk_count: 0 });
    expect(byName["lettre.txt"]?.status).toBe("indexed");
    expect(byName["lettre.txt"]?.chunk_count).toBeGreaterThan(0);
  });

  it("handles multiple documents in sequence", async () => {
    const dataDir = await tempDir();
    const first = join(dataDir, "a.txt");
    const second = join(dataDir, "b.txt");
    await writeFile(first, "Premier document pour traitement", "utf8");
    await writeFile(second, "Deuxième document pour traitement", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [first, second],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const worker = createIngestionWorker({ dataDir });
    const processed = await worker.processCase(SAMPLE_CASE.id);
    expect(processed).toBe(2);

    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data).toHaveLength(2);
    expect(listed.data.every((d) => d.status === "indexed")).toBe(true);
  });

  it("reports progress via onProgress callback", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Suivi progression", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const progressLog: Array<{ status: string }> = [];
    const worker = createIngestionWorker({
      dataDir,
      onProgress: (_caseId, _docId, status) => {
        progressLog.push({ status });
      },
    });
    await worker.processCase(SAMPLE_CASE.id);

    const statuses = progressLog.map((e) => e.status);
    expect(statuses).toContain("converting");
    expect(statuses).toContain("chunking");
    expect(statuses).toContain("indexing");
    expect(statuses).toContain("indexed");
  });

  it("marks documents as failed when normalization throws", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "bad.txt");
    await writeFile(sourcePath, "Will fail", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const failingNormalize = vi.fn().mockRejectedValue(new Error("conversion failed"));
    const worker = createIngestionWorker({
      dataDir,
      normalizeDocument: failingNormalize,
    });
    const processed = await worker.processCase(SAMPLE_CASE.id);
    expect(processed).toBe(0);

    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0]?.status).toBe("failed");
  });

  it("isolates a failing document from the other document of the same batch", async () => {
    const dataDir = await tempDir();
    const first = join(dataDir, "a.txt");
    const second = join(dataDir, "b.txt");
    await writeFile(first, "Document du lot parallèle un", "utf8");
    await writeFile(second, "Document du lot parallèle deux", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [first, second],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    // La première normalisation du lot échoue, l'autre suit le vrai pipeline.
    const { normalizeDocument } = await import(
      "../../src/api/v1/praxia/cases/document-normalizer.js"
    );
    let failedOnce = false;
    const worker = createIngestionWorker({
      dataDir,
      normalizeDocument: vi.fn(async (input: Parameters<typeof normalizeDocument>[0]) => {
        if (!failedOnce) {
          failedOnce = true;
          throw new Error("conversion failed");
        }
        return normalizeDocument(input);
      }),
    });
    const processed = await worker.processCase(SAMPLE_CASE.id);
    expect(processed).toBe(1);

    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data.map((d) => d.status).sort()).toEqual(["failed", "indexed"]);
  });

  it("stops processing when stop() is called", async () => {
    const dataDir = await tempDir();
    const first = join(dataDir, "a.txt");
    const second = join(dataDir, "b.txt");
    await writeFile(first, "Stop test premier", "utf8");
    await writeFile(second, "Stop test deuxième", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [first, second],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const worker = createIngestionWorker({ dataDir });
    // Stop immediately — should process 0 documents
    worker.stop();
    const processed = await worker.processCase(SAMPLE_CASE.id);
    expect(processed).toBe(0);

    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data.filter((d) => d.status === "queued")).toHaveLength(2);
  });

  it("returns 0 when no queued documents exist", async () => {
    const dataDir = await tempDir();
    const worker = createIngestionWorker({ dataDir });
    const processed = await worker.processCase(SAMPLE_CASE.id);
    expect(processed).toBe(0);
  });

  it("sans modèle local de conversation, la pièce passe à indexed sans contextualisation", async () => {
    vi.stubEnv("PRAXIA_CONTEXTUAL_CHUNKS", "1");
    try {
      const dataDir = await tempDir();
      const sourcePath = join(dataDir, "piece.txt");
      await writeFile(sourcePath, "Contenu à indexer sans modèle de conversation", "utf8");
      await importCaseDocumentsAsync({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        sourcePaths: [sourcePath],
        dataDir,
        cases: makePraxiaCtx().cases,
      });

      const contextualizerLlm = {
        chat: vi.fn(() => Promise.reject(new Error('model "gemma" not found, try pulling it first'))),
      };
      const embeddingClient = {
        embed: vi.fn(() => Promise.resolve([0.1, 0.2, 0.3])),
        embedBatch: vi.fn((texts: string[]) => Promise.resolve(texts.map(() => [0.1, 0.2, 0.3]))),
      };
      const worker = createIngestionWorker({ dataDir, contextualizerLlm, embeddingClient });
      expect(await worker.processCase(SAMPLE_CASE.id)).toBe(1);

      const listed = await listCaseDocuments({
        caseId: SAMPLE_CASE.id,
        cabinetId: "cab-1",
        dataDir,
        cases: makePraxiaCtx().cases,
      });
      expect(listed.data[0]?.status).toBe("indexed");
      expect(listed.data[0]?.chunk_count).toBeGreaterThan(0);
      expect(listed.data[0]?.error).toBeFalsy();
      // La recherche vectorielle bge-m3 reste alimentée.
      expect(embeddingClient.embedBatch).toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("embeds chunks inline (deferEmbedding=false) when embeddingClient is provided", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Contenu à vectoriser via bge-m3", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const embeddingClient = {
      embed: vi.fn(() => Promise.resolve([0.1, 0.2, 0.3])),
      embedBatch: vi.fn((texts: string[]) => Promise.resolve(texts.map(() => [0.1, 0.2, 0.3]))),
    };

    // deferEmbedding=false = comportement original inline
    const worker = createIngestionWorker({ dataDir, embeddingClient, deferEmbedding: false });
    const processed = await worker.processCase(SAMPLE_CASE.id);
    expect(processed).toBe(1);

    expect(embeddingClient.embedBatch).toHaveBeenCalledTimes(1);

    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0]?.status).toBe("indexed");
  });

  it("deferEmbedding=true : FTS indexé immédiatement, embedding NON appelé inline", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Texte pour test différé", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    const embeddingClient = {
      embed: vi.fn(() => Promise.resolve([0.1, 0.2, 0.3])),
      embedBatch: vi.fn((texts: string[]) => Promise.resolve(texts.map(() => [0.1, 0.2, 0.3]))),
    };

    // deferEmbedding=true (défaut) : pas d'appel embed inline
    const worker = createIngestionWorker({ dataDir, embeddingClient, deferEmbedding: true });
    const processed = await worker.processCase(SAMPLE_CASE.id);
    expect(processed).toBe(1);

    // Embedding NON appelé pendant processCase (fire-and-forget backfill asynchrone)
    expect(embeddingClient.embedBatch).not.toHaveBeenCalled();

    // Le document est bien FTS-indexé (status "indexed")
    const listed = await listCaseDocuments({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      dataDir,
      cases: makePraxiaCtx().cases,
    });
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0]?.status).toBe("indexed");
  });

  it("échec d'embedding inline → job marqué embeddingPending (récupérable, pas silencieux)", async () => {
    const dataDir = await tempDir();
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Contenu dont l'embedding va échouer", "utf8");

    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });

    // L'embedding rejette → l'upsert vectoriel inline échoue.
    const embeddingClient = {
      embed: vi.fn(() => Promise.reject(new Error("Ollama embedding failed: 503"))),
      embedBatch: vi.fn(() => Promise.reject(new Error("Ollama embedding failed: 503"))),
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    // deferEmbedding=false → embed INLINE → l'échec doit poser embeddingPending.
    const worker = createIngestionWorker({ dataDir, embeddingClient, deferEmbedding: false });
    const processed = await worker.processCase(SAMPLE_CASE.id);
    expect(processed).toBe(1);

    const jobs = await createIngestionQueue({ dataDir }).getJobs(SAMPLE_CASE.id);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.status).toBe("indexed"); // FTS5 utilisable
    expect(jobs[0]?.embeddingPending).toBe(true); // mais récupérable par le backfill
    expect(warn).toHaveBeenCalled(); // l'échec n'est plus silencieux
    warn.mockRestore();
  });

  it("recoverPendingEmbeddings relance le backfill vectoriel du dossier (reprise au boot)", async () => {
    const { runVectorBackfill } = await import("../../src/api/v1/praxia/cases/vector-backfill.js");
    vi.mocked(runVectorBackfill).mockClear();
    const dataDir = await tempDir();
    const embeddingClient = {
      embed: vi.fn(() => Promise.resolve([0.1, 0.2, 0.3])),
      embedBatch: vi.fn((t: string[]) => Promise.resolve(t.map(() => [0.1, 0.2, 0.3]))),
    };
    const worker = createIngestionWorker({ dataDir, embeddingClient });

    await worker.recoverPendingEmbeddings("case-recover");

    expect(runVectorBackfill).toHaveBeenCalledWith(
      expect.objectContaining({ dataDir, caseId: "case-recover", embeddingClient }),
    );
  });

  it("recoverPendingEmbeddings sans embeddingClient = no-op", async () => {
    const { runVectorBackfill } = await import("../../src/api/v1/praxia/cases/vector-backfill.js");
    vi.mocked(runVectorBackfill).mockClear();
    const dataDir = await tempDir();
    const worker = createIngestionWorker({ dataDir });

    await worker.recoverPendingEmbeddings("case-none");

    expect(runVectorBackfill).not.toHaveBeenCalled();
  });
});
