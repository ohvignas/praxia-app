import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { handleChatCompletions } from "../../src/api/v1/openai/chat-completions.js";
import {
  estimateWholeCaseTokens,
  loadWholeCaseSources,
  WHOLE_CASE_OUTPUT_RESERVE_TOKENS,
  wholeCaseBudgetTokens,
} from "../../src/api/v1/openai/whole-case-context.js";
import { updateCaseDocumentManifest } from "../../src/api/v1/praxia/cases/manifest.js";
import { importCaseDocuments } from "../../src/api/v1/praxia/cases/documents.js";
import { makePraxiaCtx, SAMPLE_CASE } from "../praxia/_fixtures.js";
import { makeCtx } from "./_fixtures.js";

beforeAll(() => {
  process.env.PRAXIA_DB_KEY = "07".repeat(32);
});

let dataDir = "";
let sourceDir = "";
const cases = makePraxiaCtx().cases;

async function importPiece(name: string, text: string): Promise<void> {
  const path = join(sourceDir, name);
  await writeFile(path, text, "utf8");
  await importCaseDocuments({
    caseId: SAMPLE_CASE.id,
    cabinetId: "cab-1",
    sourcePaths: [path],
    dataDir,
    cases,
  });
}

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "praxia-whole-"));
  sourceDir = await mkdtemp(join(tmpdir(), "praxia-whole-src-"));
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(sourceDir, { recursive: true, force: true });
});

const base = () => ({ dataDir, caseId: SAMPLE_CASE.id, cabinetId: "cab-1", cases });

describe("loadWholeCaseSources", () => {
  it("une source par pièce, dans l'ordre d'import, avec documentId", async () => {
    await importPiece("a-convocation.txt", "Convocation devant le conseil.");
    await importPiece("b-lettre.txt", "Lettre de licenciement.");
    const s = await loadWholeCaseSources({ ...base(), budgetTokens: 5000 });
    expect(s.map((x) => [x.n, x.label])).toEqual([
      [1, "a-convocation.txt"],
      [2, "b-lettre.txt"],
    ]);
    expect(s[0]?.documentId).toMatch(/^[a-f0-9]{64}$/);
    expect(s[0]?.snippet).toContain("Convocation devant le conseil.");
  });

  it("budget dépassé : coupe et l'écrit", async () => {
    await importPiece("longue.txt", "Un fait daté. ".repeat(400));
    const s = await loadWholeCaseSources({ ...base(), budgetTokens: 200 });
    expect(s[0]?.snippet.endsWith("(pièce tronquée)")).toBe(true);
  });

  it("les pièces qui ne tiennent plus sont listées en dernière source", async () => {
    await importPiece("a.txt", "x".repeat(2000));
    await importPiece("b.txt", "Pièce b.");
    const s = await loadWholeCaseSources({ ...base(), budgetTokens: 300 });
    expect(s).toHaveLength(2);
    expect(s[1]).toMatchObject({ n: 2, label: "Pièces non lues" });
    expect(s[1]?.snippet).toContain("faute de place : b.txt");
    expect(s[1]?.documentId).toBeUndefined();
  });
});

describe("identifiant d'affaire", () => {
  it("refuse un identifiant qui sort du dossier des affaires", async () => {
    await expect(loadWholeCaseSources({ ...base(), caseId: "../../etc", budgetTokens: 100 })).rejects.toThrow(
      "invalid case id",
    );
  });
});

describe("pièces non lues : toujours listées avec leur raison", () => {
  async function setStatus(name: string, status: "queued" | "failed"): Promise<void> {
    await updateCaseDocumentManifest(dataDir, SAMPLE_CASE.id, (m) => {
      const d = m.documents.find((x) => x.originalName === name);
      if (d) d.status = status;
    });
  }

  it("pièce en préparation, en échec, sans texte : listées, jamais passées sous silence", async () => {
    await importPiece("lue.txt", "Contrat signé le 2 mars.");
    await importPiece("attente.txt", "Texte pas encore prêt.");
    await importPiece("casse.txt", "Illisible.");
    await importPiece("scan.txt", "   ");
    await setStatus("attente.txt", "queued");
    await setStatus("casse.txt", "failed");
    const s = await loadWholeCaseSources({ ...base(), budgetTokens: 5000 });
    expect(s.map((x) => x.label)).toEqual(["lue.txt", "Pièces non lues"]);
    const unread = s[1]?.snippet ?? "";
    expect(unread).toContain("en préparation : attente.txt");
    expect(unread).toContain("échec de lecture : casse.txt");
    expect(unread).toContain("aucun texte lisible (document scanné ?) : scan.txt");
    expect(unread).toMatch(/ne conclus jamais qu'un élément est absent/i);
    // Le texte d'une pièce non prête n'est jamais envoyé.
    expect(s.map((x) => x.snippet).join("\n")).not.toContain("Texte pas encore prêt.");
  });
});

describe("budget « dossier entier » : tout tient dans num_ctx", () => {
  const saved = process.env.OLLAMA_NUM_CTX;
  afterEach(() => {
    if (saved === undefined) delete process.env.OLLAMA_NUM_CTX;
    else process.env.OLLAMA_NUM_CTX = saved;
  });

  it("budget = num_ctx − prompt réservé − réserve de sortie (chiffres)", () => {
    process.env.OLLAMA_NUM_CTX = "8192";
    // 3 000 caractères de consignes + sources juridiques + question ≈ 1 000 jetons (÷3)
    expect(estimateWholeCaseTokens("x".repeat(3000))).toBe(1000);
    expect(WHOLE_CASE_OUTPUT_RESERVE_TOKENS).toBe(2048);
    expect(wholeCaseBudgetTokens(1000)).toBe(8192 - 1000 - 2048);
    // Réservé trop gros : jamais négatif.
    expect(wholeCaseBudgetTokens(9000)).toBe(0);
  });

  it("grande fenêtre : les pièces peuvent l'occuper, la réserve de réponse grandit avec elle", () => {
    expect(wholeCaseBudgetTokens(1000, 1_048_576)).toBe(1_048_576 - 1000 - 32_768);
    expect(wholeCaseBudgetTokens(1000, 65_536)).toBe(65_536 - 1000 - 2048);
  });

  it("prompt final (consignes + pièces + sources juridiques + question) + sortie ≤ num_ctx", async () => {
    process.env.OLLAMA_NUM_CTX = "4096";
    for (let i = 0; i < 6; i++) await importPiece(`p${i}.txt`, `Fait ${i}. `.repeat(600));
    const legalSnippet = "Article L1234-1 du code du travail. ".repeat(40);
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: SAMPLE_CASE.id, jurisdiction_id: "FR" }) },
      loadWholeCaseSources: (args) => loadWholeCaseSources({ dataDir, cases, ...args }),
      legalKnowledge: {
        search: () =>
          Promise.resolve([
            { citation: "C. trav., L1234-1", title: "Préavis", url: "https://www.legifrance.gouv.fr/x", text: legalSnippet, score: 1 },
          ] as never),
      },
    });
    const question = "Synthèse du dossier. ".repeat(20);
    const out = await handleChatCompletions(
      {
        model: "m",
        praxia_case_id: SAMPLE_CASE.id,
        praxia_whole_case: true,
        messages: [{ role: "user", content: question }],
      },
      "valid-token",
      ctx,
    );
    expect(out.ok).toBe(true);
    const call = ctx.llm.chat.mock.calls[0] as [{ messages: Array<{ content: string }> }];
    const promptTokens = call[0].messages.reduce((n, m) => n + estimateWholeCaseTokens(m.content), 0);
    expect(call[0].messages[0]?.content).toContain("Article L1234-1");
    expect(promptTokens + WHOLE_CASE_OUTPUT_RESERVE_TOKENS).toBeLessThanOrEqual(4096);
    // Le budget a bien servi : au moins une pièce lue.
    expect(call[0].messages[0]?.content).toContain("Fait 0.");
  });
});

describe("praxia_whole_case dans le chat", () => {
  it("fenêtre relue chez le fournisseur AVANT le budget des pièces", async () => {
    let window = 8_192;
    const budgets: number[] = [];
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: SAMPLE_CASE.id }) },
      loadWholeCaseSources: (args) => {
        budgets.push(args.budgetTokens);
        return Promise.resolve([]);
      },
    });
    Object.assign(ctx.llm, {
      contextWindow: () => window,
      prepareContextWindow: () => {
        window = 1_048_576;
        return Promise.resolve();
      },
    });
    await handleChatCompletions(
      { model: "m", praxia_case_id: SAMPLE_CASE.id, praxia_whole_case: true, messages: [{ role: "user", content: "Synthèse" }] },
      "valid-token",
      ctx,
    );
    expect(budgets[0]).toBeGreaterThan(900_000);
  });

  it("le prompt envoyé au LLM contient le texte intégral des pièces", async () => {
    await importPiece("convocation.txt", "1. Le 8 septembre 2026, le salarié a été convoqué.");
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: SAMPLE_CASE.id }) },
      loadWholeCaseSources: (args) => loadWholeCaseSources({ dataDir, cases, ...args }),
    });
    const out = await handleChatCompletions(
      {
        model: "m",
        praxia_case_id: SAMPLE_CASE.id,
        praxia_whole_case: true,
        messages: [{ role: "user", content: "Synthèse" }],
      },
      "valid-token",
      ctx,
    );
    expect(out.ok).toBe(true);
    const call = ctx.llm.chat.mock.calls[0] as [{ messages: Array<{ content: string }> }];
    const messages = call[0].messages;
    expect(messages[0]?.content).toContain("1. Le 8 septembre 2026");
    if (out.ok && "body" in out) {
      expect(out.body.praxia_sources?.[0]).toMatchObject({ n: 1, label: "convocation.txt" });
    }
  });
});
