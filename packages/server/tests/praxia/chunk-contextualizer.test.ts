import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  contextualizeChunks,
  type ContextualizerLlm,
} from "../../src/api/v1/praxia/cases/chunk-contextualizer.js";
import type { PraxiaDocumentChunk } from "../../src/api/v1/praxia/cases/document-model.js";
import { importCaseDocumentsAsync } from "../../src/api/v1/praxia/cases/documents.js";
import { createIngestionWorker } from "../../src/api/v1/praxia/cases/ingestion-worker.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

// Les index de recherche sont chiffrés au repos avec PRAXIA_DB_KEY (32 octets hex).
beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "praxia-contextualizer-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  delete process.env.PRAXIA_CONTEXTUAL_CHUNKS;
  const { rm } = await import("node:fs/promises");
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});

function makeChunk(overrides: Partial<PraxiaDocumentChunk> = {}): PraxiaDocumentChunk {
  return {
    id: "chunk-1",
    caseId: SAMPLE_CASE.id,
    documentId: "doc-1",
    sourceRootName: "contrat.pdf",
    sourceRelativePath: "contrat.pdf",
    pageStart: 3,
    pageEnd: 4,
    headingPath: ["Contrat", "Article 7 — Résiliation"],
    text: "Chaque partie peut résilier le présent contrat avec un préavis de trois mois.",
    tokenEstimate: 20,
    sha256: "a".repeat(64),
    ...overrides,
  };
}

// Pas d'annotation ContextualizerLlm : on garde les types Mock inférés pour que
// expect(llm.chat) ne déclenche pas @typescript-eslint/unbound-method (la
// compatibilité structurelle suffit pour contextualizeChunks / le worker).
function fakeLlm(content = "Extrait de l'article 7 (résiliation) du contrat de prestation.") {
  return {
    chat: vi.fn((_input: Parameters<ContextualizerLlm["chat"]>[0]) =>
      Promise.resolve({ message: { role: "assistant" as const, content }, done: true }),
    ),
  };
}

describe("contextualizeChunks", () => {
  it("préfixe le texte indexé avec [Contexte: …] et préserve le texte original", async () => {
    const llm = fakeLlm("Extrait de l'article 7 du contrat.");
    const chunks = [makeChunk({ id: "chunk-1" }), makeChunk({ id: "chunk-2" })];

    const result = await contextualizeChunks(llm, "contrat.pdf", chunks);

    expect(result).toHaveLength(2);
    for (const [i, chunk] of result.entries()) {
      // Le texte d'affichage reste STRICTEMENT l'original.
      expect(chunk.text).toBe(chunks[i]!.text);
      // Seul le texte indexé (FTS + embedding) reçoit le préfixe.
      expect(chunk.indexText).toBe(`[Contexte: Extrait de l'article 7 du contrat.]\n${chunks[i]!.text}`);
    }
  });

  it("construit le prompt avec titre du document, section et début du texte", async () => {
    const llm = fakeLlm();
    const chunk = makeChunk();

    await contextualizeChunks(llm, "contrat-prestation.pdf", [chunk]);

    expect(llm.chat).toHaveBeenCalledTimes(1);
    const call = vi.mocked(llm.chat).mock.calls[0]![0];
    const prompt = call.messages[0]!.content;
    expect(prompt).toContain("contrat-prestation.pdf");
    expect(prompt).toContain("Contrat > Article 7 — Résiliation");
    expect(prompt).toContain(chunk.text.slice(0, 60));
  });

  it("laisse le chunk SANS préfixe quand le LLM échoue (jamais bloquant)", async () => {
    const llm = {
      chat: vi.fn(() => Promise.reject(new Error("ollama down"))),
    };
    const chunks = [makeChunk()];

    const result = await contextualizeChunks(llm, "contrat.pdf", chunks);

    expect(result).toHaveLength(1);
    expect(result[0]!.text).toBe(chunks[0]!.text);
    expect(result[0]!.indexText).toBeUndefined();
  });

  it("modèle local absent : cesse d'appeler le LLM après les premiers « not found »", async () => {
    const llm = {
      chat: vi.fn(() => Promise.reject(new Error('model "gemma" not found, try pulling it first'))),
    };
    const chunks = Array.from({ length: 12 }, (_, i) => makeChunk({ text: `Passage ${i}` }));

    const result = await contextualizeChunks(llm, "contrat.pdf", chunks);

    expect(result).toHaveLength(12);
    expect(result.every((c) => c.indexText === undefined)).toBe(true);
    // Au plus la concurrence (2) d'appels en vol avant l'arrêt, pas 12.
    expect(llm.chat.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("laisse le chunk SANS préfixe quand le LLM dépasse le timeout", async () => {
    const llm = {
      // Ne résout jamais — seul le timeout peut conclure.
      chat: vi.fn(() => new Promise<never>(() => {})),
    };
    const chunks = [makeChunk()];

    const result = await contextualizeChunks(llm, "contrat.pdf", chunks, { timeoutMs: 20 });

    expect(result).toHaveLength(1);
    expect(result[0]!.indexText).toBeUndefined();
  });

  it("limite la concurrence à 2 appels LLM simultanés", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const llm = {
      chat: vi.fn(async () => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlight--;
        return { message: { role: "assistant" as const, content: "Contexte." }, done: true };
      }),
    };
    const chunks = Array.from({ length: 6 }, (_, i) => makeChunk({ id: `chunk-${i}` }));

    await contextualizeChunks(llm, "contrat.pdf", chunks);

    expect(llm.chat).toHaveBeenCalledTimes(6);
    expect(maxInFlight).toBeLessThanOrEqual(2);
  });

  it("aplatit la phrase de contexte (pas de retours à la ligne dans le préfixe)", async () => {
    const llm = fakeLlm("Première ligne\ndeuxième  ligne\n");
    const result = await contextualizeChunks(llm, "contrat.pdf", [makeChunk()]);
    expect(result[0]!.indexText).toMatch(/^\[Contexte: Première ligne deuxième ligne\]\n/);
  });
});

describe("ingestion worker — gate PRAXIA_CONTEXTUAL_CHUNKS", () => {
  async function importOneDocument(dataDir: string): Promise<void> {
    const sourcePath = join(dataDir, "piece.txt");
    await writeFile(sourcePath, "Contenu du contrat avec préavis de résiliation.", "utf8");
    await importCaseDocumentsAsync({
      caseId: SAMPLE_CASE.id,
      cabinetId: "cab-1",
      sourcePaths: [sourcePath],
      dataDir,
      cases: makePraxiaCtx().cases,
    });
  }

  it("gate OFF (défaut) : le LLM n'est jamais appelé", async () => {
    const dataDir = await tempDir();
    await importOneDocument(dataDir);

    const llm = fakeLlm();
    const worker = createIngestionWorker({ dataDir, contextualizerLlm: llm });
    const processed = await worker.processCase(SAMPLE_CASE.id);

    expect(processed).toBe(1);
    expect(llm.chat).not.toHaveBeenCalled();
  });

  it("gate ON : les chunks sont contextualisés avant indexation", async () => {
    process.env.PRAXIA_CONTEXTUAL_CHUNKS = "1";
    const dataDir = await tempDir();
    await importOneDocument(dataDir);

    const llm = fakeLlm("Extrait du contrat (préavis).");
    // L'embedding reçoit le texte CONTEXTUALISÉ (indexText), pas l'original.
    const embeddedTexts: string[] = [];
    const embeddingClient = {
      embed: vi.fn(() => Promise.resolve([0.1, 0.2, 0.3])),
      embedBatch: vi.fn((texts: string[]) => {
        embeddedTexts.push(...texts);
        return Promise.resolve(texts.map(() => [0.1, 0.2, 0.3]));
      }),
    };

    const worker = createIngestionWorker({ dataDir, contextualizerLlm: llm, embeddingClient });
    const processed = await worker.processCase(SAMPLE_CASE.id);
    // L'embedding est différé (deferEmbedding=true) → il s'exécute dans le backfill
    // de fond : on l'attend pour des assertions et un teardown déterministes.
    await worker.whenIdle();

    expect(processed).toBe(1);
    expect(llm.chat).toHaveBeenCalled();
    expect(embeddedTexts.length).toBeGreaterThan(0);
    expect(embeddedTexts[0]).toMatch(/^\[Contexte: Extrait du contrat \(préavis\)\.\]\n/);
  });

  it("gate ON mais LLM en panne : le document s'indexe quand même", async () => {
    process.env.PRAXIA_CONTEXTUAL_CHUNKS = "1";
    const dataDir = await tempDir();
    await importOneDocument(dataDir);

    const llm = {
      chat: vi.fn(() => Promise.reject(new Error("ollama down"))),
    };
    const worker = createIngestionWorker({ dataDir, contextualizerLlm: llm });
    const processed = await worker.processCase(SAMPLE_CASE.id);

    expect(processed).toBe(1);
  });
});
