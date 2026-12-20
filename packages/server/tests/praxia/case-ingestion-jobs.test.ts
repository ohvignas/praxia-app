import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createIngestionQueue } from "../../src/api/v1/praxia/cases/ingestion-jobs.js";
import { caseDocumentsRoot } from "../../src/api/v1/praxia/cases/manifest.js";

// File-at-rest encryption (PRXENC1) requires PRAXIA_DB_KEY (32-byte hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "ab".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), "praxia-ingest-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("ingestion queue", () => {
  it("enqueues and returns jobs with queued status", async () => {
    const dataDir = await tempDir();
    const queue = createIngestionQueue({ dataDir });
    await queue.enqueue({
      documentId: "doc-1",
      caseId: "case-1",
      originalName: "avis.pdf",
      sha256: "a".repeat(64),
      createdAt: new Date().toISOString(),
    });

    const jobs = await queue.getJobs("case-1");
    expect(jobs.length).toBe(1);
    expect(jobs[0]!.status).toBe("queued");
    expect(jobs[0]!.originalName).toBe("avis.pdf");
  });

  it("writes ingestion-jobs.jsonl encrypted (no plaintext originalName)", async () => {
    process.env.PRAXIA_DB_KEY = "ab".repeat(32);
    const dataDir = await tempDir();
    const queue = createIngestionQueue({ dataDir });
    await queue.enqueue({
      documentId: "doc-secret",
      caseId: "case-1",
      originalName: "contrat-confidentiel.pdf",
      sha256: "c".repeat(64),
      createdAt: new Date().toISOString(),
    });
    const raw = await readFile(join(caseDocumentsRoot(dataDir, "case-1"), "ingestion-jobs.jsonl"));
    expect(raw.subarray(0, 7).toString("latin1")).toBe("PRXENC1");
    expect(raw.toString("utf8")).not.toContain("contrat-confidentiel.pdf");
    const jobs = await queue.getJobs("case-1");
    expect(jobs[0]!.originalName).toBe("contrat-confidentiel.pdf");
  });

  it("migrates a legacy plaintext ingestion-jobs.jsonl on the next write", async () => {
    process.env.PRAXIA_DB_KEY = "ab".repeat(32);
    const dataDir = await tempDir();
    const jobsFile = join(caseDocumentsRoot(dataDir, "case-1"), "ingestion-jobs.jsonl");
    await mkdir(caseDocumentsRoot(dataDir, "case-1"), { recursive: true });
    const legacyJob = {
      documentId: "doc-legacy",
      caseId: "case-1",
      originalName: "legacy.pdf",
      sha256: "d".repeat(64),
      status: "queued",
      errorMessage: null,
      conversionEngine: null,
      chunkCount: 0,
      indexedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await writeFile(jobsFile, `${JSON.stringify(legacyJob)}\n`, "utf8");

    const queue = createIngestionQueue({ dataDir });
    const jobs = await queue.getJobs("case-1");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.originalName).toBe("legacy.pdf");

    await queue.updateJob("case-1", "doc-legacy", { status: "converting" });

    const raw = await readFile(jobsFile);
    expect(raw.subarray(0, 7).toString("latin1")).toBe("PRXENC1");
    expect(raw.toString("utf8")).not.toContain("legacy.pdf");
    const after = await queue.getJobs("case-1");
    expect(after[0]!.originalName).toBe("legacy.pdf");
    expect(after[0]!.status).toBe("converting");
  });

  it("nextQueued returns first queued job", async () => {
    const dataDir = await tempDir();
    const queue = createIngestionQueue({ dataDir });
    await queue.enqueue({
      documentId: "doc-a",
      caseId: "case-1",
      originalName: "first.pdf",
      sha256: "a".repeat(64),
      createdAt: new Date().toISOString(),
    });
    await queue.enqueue({
      documentId: "doc-b",
      caseId: "case-1",
      originalName: "second.pdf",
      sha256: "b".repeat(64),
      createdAt: new Date().toISOString(),
    });

    const next = await queue.nextQueued("case-1");
    expect(next?.documentId).toBe("doc-a");
  });

  it("failed conversion remains visible", async () => {
    const dataDir = await tempDir();
    const queue = createIngestionQueue({ dataDir });
    await queue.enqueue({
      documentId: "doc-fail",
      caseId: "case-1",
      originalName: "corrupt.pdf",
      sha256: "f".repeat(64),
      createdAt: new Date().toISOString(),
    });

    await queue.updateJob("case-1", "doc-fail", {
      status: "failed",
      errorMessage: "conversion failed: unreadable PDF",
    });

    const jobs = await queue.getJobs("case-1");
    const failed = jobs.find((j) => j.documentId === "doc-fail");
    expect(failed?.status).toBe("failed");
    expect(failed?.errorMessage).toContain("unreadable PDF");
  });

  it("retry resets failed to queued", async () => {
    const dataDir = await tempDir();
    const queue = createIngestionQueue({ dataDir });
    await queue.enqueue({
      documentId: "doc-retry",
      caseId: "case-1",
      originalName: "retry.pdf",
      sha256: "r".repeat(64),
      createdAt: new Date().toISOString(),
    });
    await queue.updateJob("case-1", "doc-retry", { status: "failed", errorMessage: "timeout" });
    await queue.retryFailed("case-1", "doc-retry");

    const jobs = await queue.getJobs("case-1");
    const retried = jobs.find((j) => j.documentId === "doc-retry");
    expect(retried?.status).toBe("queued");
    expect(retried?.errorMessage).toBeNull();
  });

  it("cancelling does not delete the job", async () => {
    const dataDir = await tempDir();
    const queue = createIngestionQueue({ dataDir });
    await queue.enqueue({
      documentId: "doc-cancel",
      caseId: "case-1",
      originalName: "cancel.pdf",
      sha256: "c".repeat(64),
      createdAt: new Date().toISOString(),
    });
    await queue.cancel("case-1", "doc-cancel");

    const jobs = await queue.getJobs("case-1");
    expect(jobs.length).toBe(1);
    expect(jobs[0]!.status).toBe("cancelled");
  });

  it("worker processes documents one by one via nextQueued", async () => {
    const dataDir = await tempDir();
    const queue = createIngestionQueue({ dataDir });
    await queue.enqueue({
      documentId: "d1",
      caseId: "case-1",
      originalName: "a.pdf",
      sha256: "1".repeat(64),
      createdAt: new Date().toISOString(),
    });
    await queue.enqueue({
      documentId: "d2",
      caseId: "case-1",
      originalName: "b.pdf",
      sha256: "2".repeat(64),
      createdAt: new Date().toISOString(),
    });

    const first = await queue.nextQueued("case-1");
    expect(first?.documentId).toBe("d1");
    await queue.updateJob("case-1", "d1", { status: "indexed" });

    const second = await queue.nextQueued("case-1");
    expect(second?.documentId).toBe("d2");
    await queue.updateJob("case-1", "d2", { status: "indexed" });

    const none = await queue.nextQueued("case-1");
    expect(none).toBeNull();
  });
});
