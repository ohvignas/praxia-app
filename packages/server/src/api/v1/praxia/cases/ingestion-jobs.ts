import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { readTextFileMaybeEncrypted, writeEncryptedTextFile } from "./file-crypto.js";
import { caseDocumentsRoot } from "./manifest.js";

export type IngestionJobStatus = "queued" | "converting" | "chunking" | "indexing" | "indexed" | "failed" | "cancelled";

export interface IngestionJob {
  documentId: string;
  caseId: string;
  originalName: string;
  sha256: string;
  status: IngestionJobStatus;
  errorMessage: string | null;
  conversionEngine: string | null;
  chunkCount: number;
  indexedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Présent et true quand l'embedding vectoriel a été différé (deferEmbedding=true).
   *  undefined/absent = embedding fait en ligne ou non demandé. */
  embeddingPending?: boolean;
}

export interface IngestionQueue {
  enqueue(job: Omit<IngestionJob, "status" | "errorMessage" | "conversionEngine" | "chunkCount" | "indexedAt" | "updatedAt">): Promise<void>;
  getJobs(caseId: string): Promise<IngestionJob[]>;
  updateJob(caseId: string, documentId: string, update: Partial<IngestionJob>): Promise<void>;
  retryFailed(caseId: string, documentId: string): Promise<void>;
  /** Re-queue any non-indexed job (failed OR stuck mid-processing). Returns true if re-queued. */
  requeue(caseId: string, documentId: string): Promise<boolean>;
  cancel(caseId: string, documentId: string): Promise<void>;
  nextQueued(caseId: string): Promise<IngestionJob | null>;
  /** Retourne les jobs indexés dont l'embedding vectoriel est encore en attente. */
  getEmbeddingPendingJobs(caseId: string): Promise<IngestionJob[]>;
}

export function createIngestionQueue(options: { dataDir: string }): IngestionQueue {
  function jobsPath(caseId: string): string {
    return join(caseDocumentsRoot(options.dataDir, caseId), "ingestion-jobs.jsonl");
  }

  async function readJobs(caseId: string): Promise<IngestionJob[]> {
    try {
      const content = await readTextFileMaybeEncrypted(jobsPath(caseId));
      const lines = content.split("\n").filter((l) => l.trim().length > 0);
      const jobMap = new Map<string, IngestionJob>();
      for (const line of lines) {
        const job = JSON.parse(line) as IngestionJob;
        jobMap.set(job.documentId, job);
      }
      return Array.from(jobMap.values());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async function writeJobs(caseId: string, jobs: IngestionJob[]): Promise<void> {
    const dir = caseDocumentsRoot(options.dataDir, caseId);
    await mkdir(dir, { recursive: true });
    const content = jobs.map((j) => JSON.stringify(j)).join("\n") + "\n";
    await writeEncryptedTextFile(jobsPath(caseId), content);
  }

  return {
    async enqueue(job) {
      const now = new Date().toISOString();
      const fullJob: IngestionJob = {
        ...job,
        status: "queued",
        errorMessage: null,
        conversionEngine: null,
        chunkCount: 0,
        indexedAt: null,
        updatedAt: now,
      };
      const jobs = await readJobs(job.caseId);
      // Une seule ligne par document : un ré-enqueue remplace la ligne existante.
      const existing = jobs.findIndex((j) => j.documentId === job.documentId);
      if (existing === -1) jobs.push(fullJob);
      else jobs[existing] = fullJob;
      await writeJobs(job.caseId, jobs);
    },

    async getJobs(caseId) {
      return readJobs(caseId);
    },

    async updateJob(caseId, documentId, update) {
      const jobs = await readJobs(caseId);
      const idx = jobs.findIndex((j) => j.documentId === documentId);
      if (idx === -1) return;
      jobs[idx] = { ...jobs[idx]!, ...update, updatedAt: new Date().toISOString() };
      await writeJobs(caseId, jobs);
    },

    async retryFailed(caseId, documentId) {
      const jobs = await readJobs(caseId);
      const job = jobs.find((j) => j.documentId === documentId);
      if (!job || job.status !== "failed") return;
      job.status = "queued";
      job.errorMessage = null;
      job.updatedAt = new Date().toISOString();
      await writeJobs(caseId, jobs);
    },

    async requeue(caseId, documentId) {
      const jobs = await readJobs(caseId);
      const job = jobs.find((j) => j.documentId === documentId);
      if (!job) return false;
      job.status = "queued";
      job.errorMessage = null;
      job.updatedAt = new Date().toISOString();
      await writeJobs(caseId, jobs);
      return true;
    },

    async cancel(caseId, documentId) {
      const jobs = await readJobs(caseId);
      const job = jobs.find((j) => j.documentId === documentId);
      if (!job || job.status === "indexed" || job.status === "cancelled") return;
      job.status = "cancelled";
      job.updatedAt = new Date().toISOString();
      await writeJobs(caseId, jobs);
    },

    async nextQueued(caseId) {
      const jobs = await readJobs(caseId);
      return jobs.find((j) => j.status === "queued") ?? null;
    },

    async getEmbeddingPendingJobs(caseId) {
      const jobs = await readJobs(caseId);
      return jobs.filter((j) => j.status === "indexed" && j.embeddingPending === true);
    },
  };
}
