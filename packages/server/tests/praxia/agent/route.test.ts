import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { legalKnowledgeRoot } from "@praxia/legal-knowledge";
import { PassThrough } from "node:stream";
import type { Request, Response } from "express";
import { modelMessageSchema, simulateReadableStream, type ModelMessage } from "ai";
import { MockLanguageModelV3 } from "ai/test";

import { runAgentRoute, runAgentResumeRoute, runAgentStopRoute, resolveAgentJurisdiction } from "../../../src/api/v1/praxia/agent/route";
import type * as AgentModelModule from "../../../src/api/v1/praxia/agent/model";
import { LIBRARY_NOT_INSTALLED_PROMPT } from "../../../src/api/v1/praxia/agent/prompts";
import { conversationDetectionCache } from "../../../src/llm/online-pseudonymizer.js";
import { makePraxiaCtx } from "../_fixtures.js";
import { meteredFetch } from "../../../src/api/v1/egress-meter";

// Cycle de vie des processus MCP stdio (A3) : on espionne loadMcpTools/close pour
// prouver (1) qu'une entrée malformée ne spawn JAMAIS de processus, (2) qu'une
// erreur après le spawn ferme toujours les clients (pas de fuite de processus).
const { webSearchMock } = vi.hoisted(() => ({ webSearchMock: vi.fn((_query: string): Promise<unknown[]> => Promise.resolve([])) }));
// Moteur web factice : aucune requête vers DuckDuckGo pendant les tests.
vi.mock("@praxia/web-search", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  DuckDuckGoSearch: class {
    search(query: string): Promise<unknown[]> {
      return webSearchMock(query);
    }
  },
}));
const { loadMcpToolsMock, closeSpy, streamTextMock, realAi, modelHolder } = vi.hoisted((): {
  loadMcpToolsMock: ReturnType<typeof vi.fn>;
  closeSpy: ReturnType<typeof vi.fn>;
  streamTextMock: ReturnType<typeof vi.fn>;
  realAi: { streamText: ((cfg: unknown) => unknown) | undefined };
  modelHolder: { current: unknown; lastCfg: unknown; factory: ((cfg: unknown) => unknown) | undefined };
} => ({
  realAi: { streamText: undefined },
  modelHolder: { current: undefined, lastCfg: undefined, factory: undefined },
  loadMcpToolsMock: vi.fn(),
  closeSpy: vi.fn((): Promise<void> => Promise.resolve()),
  streamTextMock: vi.fn((): never => {
    throw new Error("stream boom");
  }),
}));
vi.mock("../../../src/api/v1/praxia/agent/mcp", () => ({
  mcpServersFromEnv: () => [{ command: "node", args: ["mcp-server.js"] }],
  loadMcpTools: loadMcpToolsMock,
}));
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  realAi.streamText = actual.streamText as (cfg: unknown) => unknown;
  return { ...actual, streamText: streamTextMock };
});
vi.mock("../../../src/api/v1/praxia/agent/model", async (importOriginal) => {
  // Sans modèle posé par le test (streamText factice qui lève avant tout appel) : un modèle inerte, que la route
  // peut envelopper (compteur d'appels du routage d'audit).
  const { MockLanguageModelV3: Inert } = await import("ai/test");
  const inert = new Inert();
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    createAgentModel: (cfg: unknown) => {
      modelHolder.lastCfg = cfg;
      // `factory` : le test fait construire le VRAI modèle à partir de la config de la route.
      if (modelHolder.factory) return modelHolder.factory(cfg);
      return modelHolder.current ?? inert;
    },
  };
});

function makeReq(body: unknown): Request {
  return {
    header: (name: string) => (name.toLowerCase() === "authorization" ? "Bearer valid-token" : undefined),
    body,
  } as unknown as Request;
}

function makeRes(): Response {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res as unknown as Response;
}

beforeEach(() => {
  loadMcpToolsMock.mockReset();
  loadMcpToolsMock.mockResolvedValue({ tools: {}, close: closeSpy });
  closeSpy.mockClear();
  // Restaure l'implémentation par défaut (lève « stream boom ») : un test qui
  // remplace l'implémentation (capture de config) ne doit pas fuiter sur les suivants.
  streamTextMock.mockReset();
  streamTextMock.mockImplementation((): never => {
    throw new Error("stream boom");
  });
});

describe("runAgentRoute — cycle de vie MCP", () => {
  it("messages malformés → rejette AVANT tout spawn MCP", async () => {
    const ctx = makePraxiaCtx();
    // `parts` manquant → convertToModelMessages lève. Aucun processus ne doit naître.
    const req = makeReq({ messages: [{ role: "user" }] });

    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: tmpdir() })).rejects.toThrow();
    expect(loadMcpToolsMock).not.toHaveBeenCalled();
  });

  it("erreur après le spawn (streamText lève) → close() appelé, erreur propagée", async () => {
    const ctx = makePraxiaCtx();
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Bonjour" }] }],
    });

    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: tmpdir() })).rejects.toThrow(
      "stream boom",
    );
    expect(loadMcpToolsMock).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1); // pas de processus stdio orphelin
  });
});

describe("runAgentRoute — moteur résolu (local / en ligne)", () => {
  it("mode en ligne du cabinet → modèle OpenRouter avec la clé, jamais l'env", async () => {
    const ctx = makePraxiaCtx();
    const settings = {
      mode: "online" as const,
      provider: "openrouter" as const,
      modelId: "qwen/qwen3.6-35b-a3b",
      apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
      consentAt: "2026-11-14T10:00:00.000Z",
      consentVersion: 2,
      acks: ["understood" as const, "openrouter_zdr_only" as const],
      updatedAt: "2026-11-14T10:00:00.000Z",
    };
    const get = vi.fn(() => settings);
    Object.assign(ctx, { aiModelSettings: { get, set: vi.fn() } });
    const req = makeReq({ messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Bonjour" }] }] });
    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: tmpdir() })).rejects.toThrow("stream boom");
    expect(get).toHaveBeenCalledWith({ cabinet_id: "cab-1" });
    expect(modelHolder.lastCfg).toMatchObject({
      baseUrl: "https://openrouter.ai/api/v1",
      modelId: "qwen/qwen3.6-35b-a3b",
      apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
    });
    // T12 (revue I2/I5) : outils locaux connus, outils sortants exclus, cache par fil.
    const pseudo = (modelHolder.lastCfg as { pseudonymization?: { isLocalTool: (n: string) => boolean; cache: unknown } })
      .pseudonymization;
    expect(pseudo?.cache).toBeDefined();
    expect(pseudo?.isLocalTool("rechercher_web")).toBe(false);
    expect(pseudo?.isLocalTool("outil_inconnu")).toBe(false);
  });
});

describe("runAgentRoute — portée bibliothèque (praxia_jurisdiction_id, sans dossier)", () => {
  /** Capture la config passée à streamText (puis lève pour court-circuiter le pipe). */
  function captureStreamTextConfig(): { get: () => { tools?: Record<string, unknown>; system?: string } } {
    let captured: { tools?: Record<string, unknown>; system?: string } = {};
    streamTextMock.mockImplementation(((cfg: { tools?: Record<string, unknown>; system?: string }) => {
      captured = cfg;
      throw new Error("captured");
    }) as never);
    return { get: () => captured };
  }

  // Isole l'env : la juridiction par défaut du cabinet ne doit pas fuiter dans ces tests.
  beforeEach(() => {
    vi.stubEnv("PRAXIA_LEGAL_JURISDICTION", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** dataDir vide : aucune bibliothèque installée. */
  function emptyDataDir() {
    return mkdtempSync(join(tmpdir(), "praxia-empty-"));
  }

  /** dataDir avec une bibliothèque FR réellement installée (dossier active/FR). */
  function dataDirWithLibrary() {
    const dir = mkdtempSync(join(tmpdir(), "praxia-lib-"));
    mkdirSync(join(legalKnowledgeRoot(dir), "active", "FR"), { recursive: true });
    return dir;
  }

  /** ctx avec un pack juridique branché (legalKnowledge.search mocké). */
  function ctxWithLegal(searchImpl = vi.fn().mockResolvedValue([])) {
    const ctx = makePraxiaCtx();
    return Object.assign(ctx, { legalKnowledge: { search: searchImpl } });
  }

  it("expose chercher_bibliotheque_juridique quand jurisdiction valide + pack branché", async () => {
    const cap = captureStreamTextConfig();
    const ctx = ctxWithLegal();
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Force obligatoire ?" }] }],
      praxia_jurisdiction_id: "FR",
    });

    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: dataDirWithLibrary() })).rejects.toThrow("captured");
    expect(cap.get().tools).toHaveProperty("chercher_bibliotheque_juridique");
    expect(cap.get().system).toMatch(/biblioth[eè]que juridique/i);
  });

  it("ignore une juridiction invalide → pas d'outil bibliothèque", async () => {
    const cap = captureStreamTextConfig();
    const ctx = ctxWithLegal();
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "x" }] }],
      praxia_jurisdiction_id: "ZZ-INVALID",
    });

    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: emptyDataDir() })).rejects.toThrow("captured");
    expect(cap.get().tools).not.toHaveProperty("chercher_bibliotheque_juridique");
  });

  it("avec caseId et un dossier jurisdiction_id='FR' + legalKnowledge, tools contient chercher_bibliotheque_juridique", async () => {
    const cap = captureStreamTextConfig();
    const ctx = ctxWithLegal();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Délai d'appel ?" }] }],
      caseId: "seed-case-0190",
    });

    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: dataDirWithLibrary() })).rejects.toThrow("captured");
    expect(cap.get().tools).toHaveProperty("chercher_bibliotheque_juridique");
    expect(cap.get().system).toContain("même dans ce dossier");
  });

  it("sans pack : pas d'outil, le prompt contient l'avertissement « Source non vérifiée »", async () => {
    const cap = captureStreamTextConfig();
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "x" }] }],
      caseId: "seed-case-0190",
    });

    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: emptyDataDir() })).rejects.toThrow("captured");
    expect(cap.get().tools).not.toHaveProperty("chercher_bibliotheque_juridique");
    expect(cap.get().system).not.toContain("est disponible : utilise-le pour les questions de droit");
    expect(cap.get().system).toContain("Source non vérifiée dans la bibliothèque : à confirmer.");
  });
  it("pack absent : le prompt signale que la bibliothèque n'est pas installée (articles à vérifier)", async () => {
    const cap = captureStreamTextConfig();
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "x" }] }],
      caseId: "seed-case-0190",
    });

    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: emptyDataDir() })).rejects.toThrow("captured");
    expect(cap.get().system).toContain(LIBRARY_NOT_INSTALLED_PROMPT);
  });

  it("pack présent : pas de consigne « bibliothèque non installée »", async () => {
    const cap = captureStreamTextConfig();
    const ctx = ctxWithLegal();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "x" }] }],
      caseId: "seed-case-0190",
    });

    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: dataDirWithLibrary() })).rejects.toThrow("captured");
    expect(cap.get().system).not.toContain(LIBRARY_NOT_INSTALLED_PROMPT);
  });

  it("juridiction non résolue : pas de consigne « bibliothèque non installée »", async () => {
    const cap = captureStreamTextConfig();
    const ctx = makePraxiaCtx();
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "x" }] }],
    });

    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: emptyDataDir() })).rejects.toThrow("captured");
    expect(cap.get().system).not.toContain(LIBRARY_NOT_INSTALLED_PROMPT);
  });

  it("juridiction mais aucun moteur branché : pas d'outil ni de ligne « est disponible »", async () => {
    const cap = captureStreamTextConfig();
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "x" }] }],
      caseId: "seed-case-0190",
    });
    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: dataDirWithLibrary() })).rejects.toThrow("captured");
    expect(cap.get().tools).not.toHaveProperty("chercher_bibliotheque_juridique");
    expect(cap.get().system).not.toContain("est disponible : utilise-le pour les questions de droit");
  });

  it("moteur branché mais bibliothèque non installée : pas d'outil", async () => {
    const cap = captureStreamTextConfig();
    const ctx = ctxWithLegal();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "x" }] }],
      caseId: "seed-case-0190",
    });
    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: mkdtempSync(join(tmpdir(), "praxia-nolib-")) })).rejects.toThrow("captured");
    expect(cap.get().tools).not.toHaveProperty("chercher_bibliotheque_juridique");
    expect(cap.get().system).not.toContain("est disponible : utilise-le pour les questions de droit");
  });

  it("portée cabinet (sans dossier ni juridiction dans le corps), défaut FR, pas de pack : consigne présente", async () => {
    vi.stubEnv("PRAXIA_LEGAL_JURISDICTION", "FR");
    const cap = captureStreamTextConfig();
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "x" }] }],
    });

    await expect(runAgentRoute(req, makeRes(), makePraxiaCtx(), { dataDir: emptyDataDir() })).rejects.toThrow("captured");
    expect(cap.get().system).toContain(LIBRARY_NOT_INSTALLED_PROMPT);
  });

  it("portée bibliothèque (praxia_jurisdiction_id) sans pack : consigne présente", async () => {
    const cap = captureStreamTextConfig();
    const req = makeReq({
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "x" }] }],
      praxia_jurisdiction_id: "FR",
    });

    await expect(runAgentRoute(req, makeRes(), ctxWithLegal(), { dataDir: emptyDataDir() })).rejects.toThrow("captured");
    expect(cap.get().system).toContain(LIBRARY_NOT_INSTALLED_PROMPT);
  });
});

describe("resolveAgentJurisdiction", () => {
  it("avec dossier : juridiction du dossier, sinon défaut cabinet, jamais le corps", () => {
    expect(resolveAgentJurisdiction({ caseJurisdiction: "FR", bodyJurisdiction: "BE", cabinetDefault: undefined, hasCase: true })).toBe("FR");
    expect(resolveAgentJurisdiction({ caseJurisdiction: null, bodyJurisdiction: "BE", cabinetDefault: "FR", hasCase: true })).toBe("FR");
    expect(resolveAgentJurisdiction({ caseJurisdiction: null, bodyJurisdiction: "FR", cabinetDefault: undefined, hasCase: true })).toBeUndefined();
  });

  it("sans dossier : corps de la requête, sinon défaut cabinet, valeurs invalides ignorées", () => {
    expect(resolveAgentJurisdiction({ caseJurisdiction: undefined, bodyJurisdiction: "FR", cabinetDefault: undefined, hasCase: false })).toBe("FR");
    expect(resolveAgentJurisdiction({ caseJurisdiction: undefined, bodyJurisdiction: "ZZ-INVALID", cabinetDefault: "FR", hasCase: false })).toBe("FR");
    expect(resolveAgentJurisdiction({ caseJurisdiction: undefined, bodyJurisdiction: undefined, cabinetDefault: "nope", hasCase: false })).toBeUndefined();
  });
});

describe("runAgentRoute — historique avec outil", () => {
  const toolTurn = [
    { id: "m1", role: "user", parts: [{ type: "text", text: "Résume l'affaire" }] },
    {
      id: "m2",
      role: "assistant",
      parts: [
        {
          type: "tool-consulter_affaire",
          toolCallId: "c1",
          state: "output-available",
          input: {},
          output: { titre: "Dupont" },
        },
        { type: "text", text: "Voici le résumé." },
      ],
    },
    { id: "m3", role: "user", parts: [{ type: "text", text: "Et les délais ?" }] },
  ];

  function ctxWithCompaction(summary: { summary: string; coversUpTo: string; summaryTokens: number } | null = null) {
    const ctx = makePraxiaCtx();
    const store = {
      getSummary: () => summary,
      upsertSummary: vi.fn(),
      hasVectors: () => false,
      appendMessageVectors: vi.fn(),
    };
    return Object.assign(ctx, { conversationCompaction: store });
  }

  it("un fil contenant un tour d'outil terminé produit des messages valides pour streamText", async () => {
    let captured: { messages?: unknown } = {};
    streamTextMock.mockImplementation(((cfg: { messages?: unknown }) => {
      captured = cfg;
      throw new Error("captured");
    }) as never);
    const req = makeReq({ id: "t1", messages: toolTurn });

    await expect(
      runAgentRoute(req, makeRes(), ctxWithCompaction() as never, { dataDir: tmpdir() }),
    ).rejects.toThrow("captured");
    const sent = captured.messages as ModelMessage[];
    expect(() => modelMessageSchema.array().parse(sent)).not.toThrow();
    expect(sent.filter((m) => m.role === "tool").every((m) => Array.isArray(m.content))).toBe(true);
  });

  it("un premier message à 2 311 jetons de contexte n'est pas marqué compacted", async () => {
    let metadata: ((o: { part: unknown }) => { custom?: { compacted?: boolean } } | undefined) | undefined;
    streamTextMock.mockImplementation((() => ({
      toUIMessageStream: (opts: { messageMetadata: typeof metadata }) => {
        metadata = opts.messageMetadata;
        throw new Error("captured");
      },
    })) as never);
    const req = makeReq({
      id: "t1",
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Bonjour" }] }],
    });

    await expect(
      runAgentRoute(req, makeRes(), ctxWithCompaction() as never, { dataDir: tmpdir() }),
    ).rejects.toThrow("captured");
    const out = metadata!({ part: { type: "finish", totalUsage: { inputTokens: 2311 } } });
    expect(out?.custom?.compacted).toBeUndefined();
  });

  function captureMetadata(): () => (o: { part: unknown }) => { custom?: { compacted?: boolean } } | undefined {
    let metadata: ((o: { part: unknown }) => { custom?: { compacted?: boolean } } | undefined) | undefined;
    streamTextMock.mockImplementation((() => ({
      toUIMessageStream: (opts: { messageMetadata: typeof metadata }) => {
        metadata = opts.messageMetadata;
        throw new Error("captured");
      },
    })) as never);
    return () => metadata!;
  }

  it("premier tour au-dessus du seuil : rien à résumer, donc jamais « compacted »", async () => {
    const get = captureMetadata();
    const req = makeReq({
      id: "t1",
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Bonjour" }] }],
    });
    await expect(
      runAgentRoute(req, makeRes(), ctxWithCompaction() as never, { dataDir: tmpdir() }),
    ).rejects.toThrow("captured");
    const out = get()({ part: { type: "finish", totalUsage: { inputTokens: 200_000 } } });
    expect(out?.custom?.compacted).toBeUndefined();
  });

  const longThread = (metadata?: unknown) =>
    Array.from({ length: 20 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 === 0 ? "user" : "assistant",
      parts: [{ type: "text", text: `${i} ${"Détail du dossier. ".repeat(400)}` }],
      ...(i === 3 && metadata ? { metadata } : {}),
    }));
  type Custom = { compacted?: boolean; compactedUpTo?: string; contextNotice?: { omitted: number; reason: string } };
  const finish = { part: { type: "finish", totalUsage: { inputTokens: 200_000 } } };
  const customOf = (get: ReturnType<typeof captureMetadata>, o: { part: unknown } = finish) => get()(o)?.custom as Custom | undefined;

  it("long fil sans résumé enregistré : jamais « compacted », les messages laissés de côté sont annoncés dès le début", async () => {
    const get = captureMetadata();
    const ctx = ctxWithCompaction();
    Object.assign(ctx, { chatLlm: { chat: () => new Promise(() => undefined), embed: vi.fn() } });
    const req = makeReq({ id: "fil-sans-resume", messages: longThread() });
    await expect(runAgentRoute(req, makeRes(), ctx as never, { dataDir: tmpdir() })).rejects.toThrow("captured");
    expect(customOf(get, { part: { type: "start" } })?.contextNotice).toMatchObject({ reason: "pending" });
    const out = customOf(get);
    expect(out?.compacted).toBeUndefined();
    expect(out?.contextNotice?.omitted).toBeGreaterThan(10);
  });

  it("résumé en échec : le tour suivant le dit", async () => {
    const get = captureMetadata();
    const ctx = ctxWithCompaction();
    const chat = vi.fn(() => Promise.reject(new Error("pii_timeout")));
    Object.assign(ctx, { chatLlm: { chat, embed: vi.fn() } });
    const turn = () =>
      expect(runAgentRoute(makeReq({ id: "fil-en-echec", messages: longThread() }), makeRes(), ctx as never, { dataDir: tmpdir() })).rejects.toThrow("captured");
    await turn();
    expect(customOf(get)?.contextNotice?.reason).toBe("pending");
    await vi.waitFor(() => expect(chat).toHaveBeenCalled(), { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await turn();
    expect(customOf(get, { part: { type: "start" } })?.contextNotice?.reason).toBe("failed");
    expect(customOf(get)?.compacted).toBeUndefined();
  });

  it("résumé enregistré qui couvre tout ce qui est sorti : marqué une fois, pas à chaque tour", async () => {
    const get = captureMetadata();
    const ctx = ctxWithCompaction({ summary: "Faits.", coversUpTo: "idx-18", summaryTokens: 10 });
    const turn = (metadata?: unknown) =>
      expect(runAgentRoute(makeReq({ id: "fil-resume", messages: longThread(metadata) }), makeRes(), ctx as never, { dataDir: tmpdir() })).rejects.toThrow("captured");
    await turn();
    expect(customOf(get)).toMatchObject({ compacted: true, compactedUpTo: "idx-18" });
    expect(customOf(get)?.contextNotice).toBeUndefined();
    await turn({ custom: { compacted: true, compactedUpTo: "idx-18" } });
    expect(customOf(get)?.compacted).toBeUndefined();
  });

  it("résumé partiel : pas de marqueur, seuls les messages non couverts sont comptés", async () => {
    const get = captureMetadata();
    const ctx = ctxWithCompaction({ summary: "Faits.", coversUpTo: "idx-9", summaryTokens: 10 });
    Object.assign(ctx, { chatLlm: { chat: () => new Promise(() => undefined), embed: vi.fn() } });
    await expect(
      runAgentRoute(makeReq({ id: "fil-partiel", messages: longThread() }), makeRes(), ctx as never, { dataDir: tmpdir() }),
    ).rejects.toThrow("captured");
    expect(customOf(get)?.compacted).toBeUndefined();
    expect(customOf(get)?.contextNotice?.omitted).toBeLessThan(10);
  });

  it("en ligne : le résumé attend la fin de la question en cours, puis réutilise les analyses de masquage du fil", async () => {
    const chat = vi.fn((_input: { online?: { detectionCache?: unknown; maxTokens?: number }; messages: Array<{ parts?: string[] }> }) =>
      Promise.reject(new Error("arrêt du test")),
    );
    const ctx = ctxWithCompaction();
    const settings = {
      mode: "online", provider: "openrouter", modelId: "qwen/qwen4-35b-a3b", apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
      consentAt: "2026-11-14T10:00:00.000Z", consentVersion: 2, acks: ["understood", "openrouter_zdr_only"],
      updatedAt: "2026-11-14T10:00:00.000Z", contextLimit: 16_384,
    };
    Object.assign(ctx, { chatLlm: { chat, embed: vi.fn() }, aiModelSettings: { get: () => settings, set: vi.fn() } });
    streamTextMock.mockImplementation((() => ({
      toUIMessageStream: (opts: { messageMetadata: (o: { part: unknown }) => unknown }) => {
        opts.messageMetadata(finish); // question encore en cours : le tour n'est pas retiré
        throw new Error("captured");
      },
    })) as never);
    await expect(
      runAgentRoute(makeReq({ id: "fil-en-ligne", messages: longThread() }), makeRes(), ctx as never, { dataDir: tmpdir() }),
    ).rejects.toThrow("captured");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(chat).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(chat).toHaveBeenCalledOnce(), { timeout: 4000 });
    const input = chat.mock.calls[0]![0];
    expect(input.online?.detectionCache).toBe(conversationDetectionCache("fil-en-ligne"));
    expect(input.messages[1]?.parts).toContain(longThread()[0]!.parts[0]!.text);
  });

  it("sans identifiant de fil : aucun résumé possible, dit tel quel", async () => {
    const get = captureMetadata();
    await expect(
      runAgentRoute(makeReq({ messages: longThread() }), makeRes(), ctxWithCompaction() as never, { dataDir: tmpdir() }),
    ).rejects.toThrow("captured");
    expect(customOf(get)?.contextNotice?.reason).toBe("unavailable");
  });

  it("fenêtre du modèle relue chez le fournisseur avant de calculer le budget", async () => {
    const ctx = makePraxiaCtx();
    const prepareContextWindow = vi.fn(() => Promise.resolve());
    Object.assign(ctx, { chatLlm: { prepareContextWindow } });
    const req = makeReq({ messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Bonjour" }] }] });
    await expect(runAgentRoute(req, makeRes(), ctx, { dataDir: tmpdir() })).rejects.toThrow("stream boom");
    expect(prepareContextWindow).toHaveBeenCalledOnce();
  });

  it("motif de fin « length » ou « content-filter » posé dans metadata.custom.finishReason, jamais « stop »", async () => {
    const get = captureMetadata();
    const req = makeReq({
      id: "t1",
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Bonjour" }] }],
    });
    await expect(
      runAgentRoute(req, makeRes(), ctxWithCompaction() as never, { dataDir: tmpdir() }),
    ).rejects.toThrow("captured");
    const read = (finishReason: string) =>
      (get()({ part: { type: "finish", totalUsage: { inputTokens: 10 }, finishReason } }) as {
        custom?: { finishReason?: string };
      } | undefined)?.custom?.finishReason;
    expect(read("length")).toBe("length");
    expect(read("content-filter")).toBe("content-filter");
    expect(read("stop")).toBeUndefined();
  });
});


describe("runAgentRoute — portée dossier : outils de navigation", () => {
  const navTools = {
    ouvrir_pieces: { description: "Ouvre l'onglet Pièces", parameters: { type: "object", properties: {} } },
    ouvrir_dossier: { description: "Ouvre un dossier", parameters: { type: "object", properties: {} } },
  };
  function capture(): { get: () => { tools?: Record<string, unknown> } } {
    let captured: { tools?: Record<string, unknown> } = {};
    streamTextMock.mockImplementation(((cfg: { tools?: Record<string, unknown> }) => {
      captured = cfg;
      throw new Error("captured");
    }) as never);
    return { get: () => captured };
  }
  const msgs = [{ id: "m1", role: "user", parts: [{ type: "text", text: "Quels délais ?" }] }];

  it("portée dossier : ouvrir_pieces n'est pas exposé au modèle", async () => {
    const cap = capture();
    const req = makeReq({ messages: msgs, caseId: "seed-case-0190", tools: navTools });
    await expect(runAgentRoute(req, makeRes(), makePraxiaCtx(), { dataDir: tmpdir() })).rejects.toThrow("captured");
    expect(cap.get().tools).not.toHaveProperty("ouvrir_pieces");
    expect(cap.get().tools).not.toHaveProperty("ouvrir_dossier");
    expect(cap.get().tools).toHaveProperty("lire_piece");
  });

  it("sans dossier : la navigation reste exposée", async () => {
    const cap = capture();
    const req = makeReq({ messages: msgs, tools: navTools });
    await expect(runAgentRoute(req, makeRes(), makePraxiaCtx(), { dataDir: tmpdir() })).rejects.toThrow("captured");
    expect(cap.get().tools).toHaveProperty("ouvrir_pieces");
  });
});

describe("runAgentRoute — relance après une annonce sans action", () => {
  const usage = {
    inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 5, text: 5, reasoning: undefined },
  };
  const finish = (unified: "stop" | "tool-calls") => ({
    type: "finish" as const,
    finishReason: { unified, raw: undefined },
    usage,
  });
  const textStep = (id: string, text: string) => [
    { type: "stream-start" as const, warnings: [] },
    { type: "text-start" as const, id },
    { type: "text-delta" as const, id, delta: text },
    { type: "text-end" as const, id },
    finish("stop"),
  ];
  const toolStep = [
    { type: "stream-start" as const, warnings: [] },
    {
      type: "tool-call" as const,
      toolCallId: "call-1",
      toolName: "lire_piece",
      input: JSON.stringify({ piece: "lettre-licenciement.txt" }),
    },
    finish("tool-calls"),
  ];

  function mockModel(steps: unknown[][]) {
    let i = 0;
    const model = new MockLanguageModelV3({
      doStream: () =>
        Promise.resolve({
          stream: simulateReadableStream({ chunks: steps[i++] ?? textStep("x", "…") }) as never,
        }),
    });
    modelHolder.current = model;
    return model;
  }

  function makeStreamRes() {
    const out = new PassThrough();
    const chunks: string[] = [];
    out.on("data", (c: Buffer) => chunks.push(c.toString("utf8")));
    const done = new Promise<void>((resolve) => out.on("end", resolve));
    const res = Object.assign(out, { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() });
    return { res: res as unknown as Response, body: async () => (await done, chunks.join("")) };
  }

  const req = () =>
    makeReq({
      id: "t1",
      caseId: "seed-case-0190",
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Résume les faits reprochés." }] }],
    });

  beforeEach(() => {
    streamTextMock.mockReset();
    streamTextMock.mockImplementation(((cfg: unknown) => realAi.streamText?.(cfg)) as never);
  });

  it("une étape « Je vais utiliser l'outil X » sans appel déclenche une relance unique, outil exigé", async () => {
    const model = mockModel([
      textStep("a", "Je vais utiliser l'outil consulter_affaire. Veuillez patienter."),
      toolStep,
      textStep("b", "Le délai de contestation est de 12 mois [Pièce: lettre-licenciement.txt]."),
    ]);
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, makePraxiaCtx(), { dataDir: tmpdir() });
    const sse = await body();

    expect(model.doStreamCalls).toHaveLength(3);
    expect(model.doStreamCalls[0]?.toolChoice).not.toEqual({ type: "required" });
    expect(model.doStreamCalls[1]?.toolChoice).toEqual({ type: "required" });
    expect(model.doStreamCalls[2]?.toolChoice).not.toEqual({ type: "required" });
    // La relance repart de l'historique + l'annonce déjà produite.
    expect(JSON.stringify(model.doStreamCalls[1]?.prompt)).toContain("Je vais utiliser l'outil");
    // Un seul `start` et un seul `finish` dans le flux final ; la réponse est bien streamée.
    expect(sse.match(/"type":"start"/g)).toHaveLength(1);
    expect(sse.match(/"type":"finish"/g)).toHaveLength(1);
    expect(sse).toContain("[non trouvé dans la bibliothèque]");
    expect(sse).not.toContain("12 mois");
    expect(closeSpy).toHaveBeenCalled();
  });

  it("une réponse normale ne déclenche aucune relance et le flux se termine par `finish`", async () => {
    const model = mockModel([textStep("a", "Le salarié a reçu une lettre [Pièce: lettre-licenciement.txt].")]);
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, makePraxiaCtx(), { dataDir: tmpdir() });
    const sse = await body();

    expect(model.doStreamCalls).toHaveLength(1);
    expect(sse.match(/"type":"start"/g)).toHaveLength(1);
    expect(sse.match(/"type":"finish"/g)).toHaveLength(1);
    expect(sse).toContain("Le salarié a reçu une lettre");
  });

  // Vrai fournisseur OpenAI-compatible (@ai-sdk/openai-compatible) sur du SSE brut : le motif « tool_calls » d'une étape
  // d'appel d'outil et un [DONE] sans motif ne doivent jamais être pris pour une erreur.
  async function realProviderModel(responses: string[][]) {
    const actual = await vi.importActual<typeof AgentModelModule>(
      "../../../src/api/v1/praxia/agent/model",
    );
    let i = 0;
    const fetchFn = vi.fn(() => {
      const events = responses[i++] ?? [];
      const enc = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          for (const e of events) c.enqueue(enc.encode(e));
          c.close();
        },
      });
      return Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }));
    });
    modelHolder.current = actual.createAgentModel({ kind: "local", baseUrl: "http://127.0.0.1:11434/v1", modelId: "gemma4:e4b", fetch: fetchFn });
    return fetchFn;
  }
  const raw = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
  const toolCallStep = [
    raw({
      id: "c1",
      choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "call-1", type: "function", function: { name: "lire_piece", arguments: JSON.stringify({ piece: "lettre-licenciement.txt" }) } }] }, finish_reason: null }],
    }),
    raw({ id: "c1", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] }),
    "data: [DONE]\n\n",
  ];

  it("étape terminée par « tool_calls » (vrai fournisseur) : pas d'erreur, la boucle continue jusqu'à la réponse", async () => {
    const fetchFn = await realProviderModel([
      toolCallStep,
      [
        raw({ id: "c2", choices: [{ index: 0, delta: { role: "assistant", content: "Voici le résumé des faits reprochés." }, finish_reason: null }] }),
        raw({ id: "c2", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }),
        "data: [DONE]\n\n",
      ],
    ]);
    const { res, body } = makeStreamRes();
    await runAgentRoute(req(), res, makePraxiaCtx(), { dataDir: tmpdir() });
    const sse = await body();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(sse).toContain('"toolName":"lire_piece"');
    expect(sse).toContain("Voici le résumé des faits reprochés.");
    expect(sse).not.toContain('"type":"error"');
    expect(sse.match(/"type":"finish"/g)).toHaveLength(1);
  });

  it("[DONE] sans motif de fin (fournisseur OpenAI-compatible) : réponse rendue, pas d'erreur", async () => {
    await realProviderModel([
      [
        raw({ id: "c3", choices: [{ index: 0, delta: { role: "assistant", content: "Le salarié a reçu une lettre [Pièce: lettre-licenciement.txt]." }, finish_reason: null }] }),
        "data: [DONE]\n\n",
      ],
    ]);
    const { res, body } = makeStreamRes();
    await runAgentRoute(req(), res, makePraxiaCtx(), { dataDir: tmpdir() });
    const sse = await body();
    expect(sse).toContain("Le salarié a reçu une lettre");
    expect(sse).not.toContain('"type":"error"');
    expect(sse.match(/"type":"finish"/g)).toHaveLength(1);
  });

  it("la relance est unique même si la 2e étape annonce encore", async () => {
    const model = mockModel([
      textStep("a", "Je vais rechercher les faits. Veuillez patienter."),
      textStep("b", "Je vais lire la pièce. Veuillez patienter."),
    ]);
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, makePraxiaCtx(), { dataDir: tmpdir() });
    await body();

    expect(model.doStreamCalls).toHaveLength(2);
  });

  it("un tour de chat agent écrit une entrée d'audit (succès, local)", async () => {
    mockModel([textStep("a", "Le salaire est de 2 850 € brut.")]);
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    await body();

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action_type: "chat",
        case_file_id: "seed-case-0190",
        routing_decision: "local",
        status: "success",
      }),
    );
  });

  it("caseId inconnu ou d'un autre cabinet → audit avec case_file_id null", async () => {
    mockModel([textStep("a", "Réponse.")]);
    const ctx = makePraxiaCtx();
    const { res, body } = makeStreamRes();
    const unknownReq = makeReq({
      id: "t1",
      caseId: "../etc/arbitraire",
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Bonjour" }] }],
    });

    await runAgentRoute(unknownReq, res, ctx, { dataDir: tmpdir() });
    await body();

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ case_file_id: null }));
  });

  it("tour en ligne : l'audit dit « online » sans jamais contenir la clé", async () => {
    mockModel([textStep("a", "Réponse.")]);
    const ctx = makePraxiaCtx();
    Object.assign(ctx, {
      aiModelSettings: {
        get: () => ({
          mode: "online",
          provider: "openrouter",
          modelId: "qwen/qwen3.6-35b-a3b",
          apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
          consentAt: "2026-11-14T10:00:00.000Z",
          consentVersion: 2,
          acks: ["understood" as const, "openrouter_zdr_only" as const],
          updatedAt: "2026-11-14T10:00:00.000Z",
        }),
        set: vi.fn(),
      },
    });
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    await body();

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    const entry = ctx.audit.log.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(entry).toMatchObject({ routing_decision: "online", routing_reason: "openrouter", status: "success" });
    expect(JSON.stringify(entry)).not.toContain("FAKEFAKE");
  });

  // Audit 15/11, point 5 : le journal du tour en ligne note le nombre réel de valeurs masquées (jamais un zéro écrit en dur).
  describe("pii_detected_count de l'audit", () => {
    afterEach(() => {
      modelHolder.factory = undefined;
    });

    const textReply = `data: ${JSON.stringify({ id: "c1", choices: [{ index: 0, delta: { role: "assistant", content: "Bien reçu." }, finish_reason: null }] })}\n\ndata: [DONE]\n\n`;

    async function auditedTurn(mode: "online" | "local", text: string, replies: string[] = [textReply]): Promise<Record<string, unknown>> {
      const { setGlinerDetector } = await import("@praxia/pii-detector");
      const actual = await vi.importActual<typeof AgentModelModule>("../../../src/api/v1/praxia/agent/model");
      setGlinerDetector({
        detect: (t: string) =>
          Promise.resolve(
            ["Dupont", "Martin"].flatMap((name) =>
              t.includes(name)
                ? [{ type: "person_name" as const, method: "gliner" as const, start: t.indexOf(name), end: t.indexOf(name) + name.length, value: name, confidence: 0.99 }]
                : [],
            ),
          ),
      });
      let call = 0;
      const fakeFetch = vi.fn(() =>
        Promise.resolve(new Response(replies[Math.min(call++, replies.length - 1)], { status: 200, headers: { "content-type": "text/event-stream" } })),
      );
      modelHolder.factory = (cfg) => actual.createAgentModel({ ...(cfg as Parameters<typeof actual.createAgentModel>[0]), fetch: fakeFetch });
      const ctx = makePraxiaCtx();
      if (mode === "online") {
        Object.assign(ctx, {
          aiModelSettings: {
            get: () => ({
              mode: "online",
              provider: "openrouter",
              modelId: "qwen/qwen3.6-35b-a3b",
              apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
              consentAt: "2026-11-14T10:00:00.000Z",
              consentVersion: 2,
              acks: ["understood" as const, "openrouter_zdr_only" as const],
              updatedAt: "2026-11-14T10:00:00.000Z",
            }),
            set: vi.fn(),
          },
        });
      }
      const { res, body } = makeStreamRes();
      try {
        await runAgentRoute(makeReq({ id: "t-pii", messages: [{ id: "m1", role: "user", parts: [{ type: "text", text }] }] }), res, ctx, { dataDir: tmpdir() });
        await body();
      } finally {
        setGlinerDetector(null);
      }
      expect(ctx.audit.log).toHaveBeenCalledTimes(1);
      return ctx.audit.log.mock.calls[0]?.[0] as Record<string, unknown>;
    }

    it("tour en ligne : « Maître Dupont représente Mme Martin » → 2 éléments masqués", async () => {
      streamTextMock.mockReset();
      streamTextMock.mockImplementation(((cfg: unknown) => realAi.streamText?.(cfg)) as never);
      const entry = await auditedTurn("online", "Maître Dupont représente Mme Martin");
      expect(entry).toMatchObject({ routing_decision: "online", pii_detected_count: 2 });
    });

    it("tour en ligne avec un appel d'outil (deux requêtes au modèle) : toujours 2, pas 4", async () => {
      streamTextMock.mockReset();
      streamTextMock.mockImplementation(((cfg: unknown) => realAi.streamText?.(cfg)) as never);
      const toolCall =
        raw({
          id: "c0",
          choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "call-1", type: "function", function: { name: "chercher_dossier", arguments: JSON.stringify({ query: "licenciement" }) } }] }, finish_reason: null }],
        }) +
        raw({ id: "c0", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] }) +
        "data: [DONE]\n\n";
      const entry = await auditedTurn("online", "Maître Dupont représente Mme Martin", [toolCall, textReply]);
      expect(entry).toMatchObject({ routing_decision: "online", pii_detected_count: 2 });
    });

    it("tour local : 0", async () => {
      streamTextMock.mockReset();
      streamTextMock.mockImplementation(((cfg: unknown) => realAi.streamText?.(cfg)) as never);
      const entry = await auditedTurn("local", "Maître Dupont représente Mme Martin");
      expect(entry).toMatchObject({ routing_decision: "local", pii_detected_count: 0 });
    });
  });

  it("« Arrêter » (POST /v1/agent/chat/stop) coupe la génération et écrit une entrée d'audit « cancelled »", async () => {
    const chunks = [
      { type: "stream-start" as const, warnings: [] },
      { type: "text-start" as const, id: "a" },
      ...Array.from({ length: 40 }, (_, i) => ({ type: "text-delta" as const, id: "a", delta: `mot${i} ` })),
      { type: "text-end" as const, id: "a" },
      finish("stop"),
    ];
    const model = new MockLanguageModelV3({
      doStream: () => Promise.resolve({ stream: simulateReadableStream({ chunks, chunkDelayInMs: 20 }) as never }),
    });
    modelHolder.current = model;
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    const header = (res.setHeader as ReturnType<typeof vi.fn>).mock.calls.find(([k]) => k === "x-resumable-stream-id");
    const streamId = header?.[1] as string;
    expect(streamId).toBeTruthy();
    await new Promise((r) => setTimeout(r, 120));

    // Un autre cabinet ne peut pas arrêter ce tour.
    const otherCtx = makePraxiaCtx();
    (otherCtx.auth.verifyBearer as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: 7, cabinetId: "autre-cabinet" });
    const refused = makeRes();
    await runAgentStopRoute(makeReq({ streamId }), refused, otherCtx);
    expect((refused.status as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toBe(404);

    const stopped = makeRes();
    await runAgentStopRoute(makeReq({ streamId }), stopped, ctx);
    expect((stopped.status as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toBe(200);
    const sse = await body();

    expect(sse).not.toContain("mot39");
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action_type: "chat", status: "cancelled" }));
    // Tour terminé : l'id n'arrête plus rien.
    const late = makeRes();
    await runAgentStopRoute(makeReq({ streamId }), late, ctx);
    expect((late.status as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toBe(404);
  });

  const streamIdOf = (res: Response) =>
    (res.setHeader as unknown as ReturnType<typeof vi.fn>).mock.calls.find(([k]) => k === "x-resumable-stream-id")?.[1] as string;
  const statusOf = (res: Response) => (res.status as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as number;
  const slowChunks = () => [
    { type: "stream-start" as const, warnings: [] },
    { type: "text-start" as const, id: "a" },
    ...Array.from({ length: 40 }, (_, i) => ({ type: "text-delta" as const, id: "a", delta: `mot${i} ` })),
    { type: "text-end" as const, id: "a" },
    finish("stop"),
  ];

  it("« Arrêter » pendant un outil : l'outil s'arrête au prochain point d'attente, une seule ligne « cancelled »", async () => {
    const model = mockModel([
      [
        { type: "stream-start" as const, warnings: [] },
        { type: "tool-call" as const, toolCallId: "call-r", toolName: "recherche_approfondie", input: JSON.stringify({ question: "délai de contestation" }) },
        finish("tool-calls"),
      ],
      textStep("b", "Réponse après la recherche."),
    ]);
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    let seen: AbortSignal | undefined;
    ctx.llm.chat.mockImplementation(((input: { signal?: AbortSignal }) => {
      seen = input.signal;
      return new Promise((resolve) =>
        setTimeout(() => resolve({ message: { role: "assistant", content: '{"query":"délai","done":false}' } }), 3000),
      );
    }) as never);
    const { res, body } = makeStreamRes();
    const r = makeReq({
      id: "t1",
      caseId: "seed-case-0190",
      capabilities: { deepResearch: true },
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Analyse le délai de contestation." }] }],
    });

    await runAgentRoute(r, res, ctx, { dataDir: tmpdir() });
    await vi.waitFor(() => expect(ctx.llm.chat).toHaveBeenCalledTimes(1));
    const stopped = makeRes();
    await runAgentStopRoute(makeReq({ streamId: streamIdOf(res) }), stopped, ctx);
    expect(statusOf(stopped)).toBe(200);
    const started = Date.now();
    await body();

    expect(Date.now() - started).toBeLessThan(1500);
    expect(seen?.aborted).toBe(true);
    expect(ctx.llm.chat).toHaveBeenCalledTimes(1);
    expect(model.doStreamCalls).toHaveLength(1);
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled" }));
  });

  it("connexion fermée avant l'envoi des en-têtes : la génération s'arrête (« cancelled »), elle ne va pas au bout en silence", async () => {
    modelHolder.current = new MockLanguageModelV3({
      doStream: () => Promise.resolve({ stream: simulateReadableStream({ chunks: slowChunks(), chunkDelayInMs: 20 }) as never }),
    });
    const ctx = makePraxiaCtx();
    const { res } = makeStreamRes();
    Object.assign(res, { headersSent: false });
    const started = Date.now();

    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    await new Promise((r) => setTimeout(r, 60));
    res.emit("close");
    // Le flux complet dure ~800 ms (40 fragments à 20 ms) : l'audit arrive bien avant.
    await vi.waitFor(() => expect(ctx.audit.log).toHaveBeenCalled(), { timeout: 2000 });

    expect(Date.now() - started).toBeLessThan(600);
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled" }));
  });

  it("arrêt reçu après la fin du modèle, avant l'audit : la réponse complète reste « success »", async () => {
    mockModel([textStep("a", "Réponse complète.")]);
    let releaseClose = (): void => {};
    closeSpy.mockImplementationOnce((() => new Promise<void>((resolve) => (releaseClose = resolve))) as never);
    const ctx = makePraxiaCtx();
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    await vi.waitFor(() => expect(closeSpy).toHaveBeenCalled());
    const late = makeRes();
    await runAgentStopRoute(makeReq({ streamId: streamIdOf(res) }), late, ctx);
    releaseClose();
    await body();

    expect(statusOf(late)).toBe(404);
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ status: "success" }));
  });

  it("arrêt et reprise réservés à l'auteur du tour : autre cabinet ou autre utilisateur du cabinet → même réponse qu'un id inconnu", async () => {
    modelHolder.current = new MockLanguageModelV3({
      doStream: () => Promise.resolve({ stream: simulateReadableStream({ chunks: slowChunks(), chunkDelayInMs: 20 }) as never }),
    });
    const ctx = makePraxiaCtx();
    const { res, body } = makeStreamRes();
    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    const streamId = streamIdOf(res);
    expect(streamId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

    for (const other of [
      makePraxiaCtx({ userId: 7, cabinetId: "autre-cabinet", isAdmin: false }),
      makePraxiaCtx({ userId: 43, cabinetId: "cab-1", isAdmin: false }),
    ]) {
      const refused = makeRes();
      await runAgentStopRoute(makeReq({ streamId }), refused, other);
      expect(statusOf(refused)).toBe(404);
      const unknown = makeRes();
      await runAgentStopRoute(makeReq({ streamId: "inconnu" }), unknown, other);
      expect((refused.json as unknown as ReturnType<typeof vi.fn>).mock.calls[0]).toEqual(
        (unknown.json as unknown as ReturnType<typeof vi.fn>).mock.calls[0],
      );
      // Reprise refusée : 204, comme un id inconnu ou expiré (l'app retombe sur l'historique, sans message d'erreur).
      const resumeOf = async (id: string) => {
        const out = Object.assign(makeRes(), { end: vi.fn() });
        await runAgentResumeRoute({ ...makeReq({}), query: { streamId: id } } as unknown as Request, out, other);
        return out;
      };
      const resumeRes = await resumeOf(streamId);
      const resumeUnknown = await resumeOf("inconnu");
      expect(statusOf(resumeRes)).toBe(204);
      expect(statusOf(resumeUnknown)).toBe(204);
      expect((resumeRes.json as unknown as ReturnType<typeof vi.fn>).mock.calls).toEqual([]);
    }
    const sse = await body();
    expect(sse).toContain("mot39");
  });

  it("poste Praxia Link (même identité que l'hôte, autre jeton) : il ne peut ni arrêter ni reprendre le tour de l'hôte", async () => {
    modelHolder.current = new MockLanguageModelV3({
      doStream: () => Promise.resolve({ stream: simulateReadableStream({ chunks: slowChunks(), chunkDelayInMs: 20 }) as never }),
    });
    const ctx = makePraxiaCtx();
    // Même identité que l'hôte pour le jeton du poste Link (comme `LINK_DEVICE_IDENTITY`, userId 42, même cabinet).
    const host = await ctx.auth.verifyBearer("valid-token");
    (ctx.auth.verifyBearer as ReturnType<typeof vi.fn>).mockImplementation(((token: string | null) =>
      Promise.resolve(token === "valid-token" || token === "jeton-du-poste-link" ? host : null)) as never);
    const { res, body } = makeStreamRes();
    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    const streamId = streamIdOf(res);
    // Le poste Link est authentifié avec la même identité (userId 42, même cabinet), mais par son propre jeton.
    const linkReq = (extra: Record<string, unknown>) =>
      ({
        header: (name: string) => (name.toLowerCase() === "authorization" ? "Bearer jeton-du-poste-link" : undefined),
        ...extra,
      }) as unknown as Request;

    const refused = makeRes();
    await runAgentStopRoute(linkReq({ body: { streamId } }), refused, ctx);
    expect(statusOf(refused)).toBe(404);
    const resumeRes = Object.assign(makeRes(), { end: vi.fn() });
    await runAgentResumeRoute(linkReq({ query: { streamId } }), resumeRes, ctx);
    expect(statusOf(resumeRes)).toBe(204);

    const sse = await body();
    expect(sse).toContain("mot39");
    // L'hôte, lui, garde la main sur ses tours (même jeton) : vérifié par les autres tests d'arrêt.
  });

  it("modèle local + bibliothèque juridique en ligne : audit « web_n1_legal_source », raison « legal-api », jamais « online »", async () => {
    mockModel([
      [
        { type: "stream-start" as const, warnings: [] },
        { type: "tool-call" as const, toolCallId: "call-l", toolName: "chercher_bibliotheque_juridique", input: JSON.stringify({ query: "délai de contestation licenciement" }) },
        finish("tool-calls"),
      ],
      textStep("b", "Réponse."),
    ]);
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    // La recherche part réellement (fetch compté) : seul un envoi est noté au routage.
    const remoteSearch = vi.fn(() => meteredFetch(() => Promise.resolve(new Response("[]")))("https://legal.test/search").then(() => []));
    Object.assign(ctx, {
      remoteLegalSearch: {
        available: () => Promise.resolve(true),
        search: remoteSearch,
        searchRaw: vi.fn(),
        readArticle: vi.fn(),
      },
    });
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    await body();

    expect(remoteSearch).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log.mock.calls[0]?.[0]).toMatchObject({ routing_decision: "web_n1_legal_source", routing_reason: "legal-api" });
  });

  it("bibliothèque juridique : un refus avant l'envoi (rien n'est parti) laisse le routage « local »", async () => {
    mockModel([
      [
        { type: "stream-start" as const, warnings: [] },
        { type: "tool-call" as const, toolCallId: "call-l", toolName: "chercher_bibliotheque_juridique", input: JSON.stringify({ query: "RG 21/01234" }) },
        finish("tool-calls"),
      ],
      textStep("b", "Réponse."),
    ]);
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const remoteSearch = vi.fn(() => Promise.reject(new Error("Numéro d'affaire refusé avant l'envoi.")));
    Object.assign(ctx, {
      remoteLegalSearch: { available: () => Promise.resolve(true), search: remoteSearch, searchRaw: vi.fn(), readArticle: vi.fn() },
    });
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    await body();

    expect(remoteSearch).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log.mock.calls[0]?.[0]).toMatchObject({ routing_decision: "local", routing_reason: null });
  });

  it("modèle local + recherche web : audit « web_n2_search_api », raison « duckduckgo »", async () => {
    webSearchMock.mockClear();
    mockModel([
      [
        { type: "stream-start" as const, warnings: [] },
        { type: "tool-call" as const, toolCallId: "call-w", toolName: "rechercher_web", input: JSON.stringify({ query: "barème indemnités licenciement" }) },
        finish("tool-calls"),
      ],
      textStep("b", "Réponse."),
    ]);
    const ctx = makePraxiaCtx();
    const { res, body } = makeStreamRes();
    const r = makeReq({
      id: "t1",
      capabilities: { webSearch: true },
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Cherche le barème sur le web." }] }],
    });

    await runAgentRoute(r, res, ctx, { dataDir: tmpdir() });
    await body();

    expect(webSearchMock).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log.mock.calls[0]?.[0]).toMatchObject({ routing_decision: "web_n2_search_api", routing_reason: "duckduckgo" });
  });

  it("moteur en ligne, tour arrêté avant tout appel du modèle : rien n'est parti, routage « local »", async () => {
    const model = mockModel([textStep("a", "Réponse.")]);
    const ctx = makePraxiaCtx();
    Object.assign(ctx, {
      aiModelSettings: {
        get: () => ({
          mode: "online",
          provider: "openrouter",
          modelId: "qwen/qwen3.6-35b-a3b",
          apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
          consentAt: "2026-11-14T10:00:00.000Z",
          consentVersion: 2,
          acks: ["understood" as const, "openrouter_zdr_only" as const],
          updatedAt: "2026-11-14T10:00:00.000Z",
        }),
        set: vi.fn(),
      },
    });
    const { res } = makeStreamRes();
    // Connexion déjà fermée, avant les en-têtes : le tour s'arrête avant d'appeler le modèle.
    Object.assign(res, { headersSent: false, destroyed: true });

    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    await vi.waitFor(() => expect(ctx.audit.log).toHaveBeenCalled(), { timeout: 2000 });

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log.mock.calls[0]?.[0]).toMatchObject({ status: "cancelled", routing_decision: "local", routing_reason: null });
    void model;
  });

  it("« Arrêter » pendant une écriture déjà validée : l'écriture va au bout avant que le tour soit noté arrêté", async () => {
    modelHolder.current = new MockLanguageModelV3({
      doStream: () => Promise.resolve({ stream: simulateReadableStream({ chunks: slowChunks(), chunkDelayInMs: 20 }) as never }),
    });
    const ctx = makePraxiaCtx();
    let created = false;
    ctx.cases.create.mockImplementation((() =>
      new Promise((resolve) =>
        setTimeout(() => {
          created = true;
          resolve({ id: "dossier-nouveau", reference: "Dupont c/ Martin" });
        }, 400),
      )) as never);
    const { res, body } = makeStreamRes();
    const r = makeReq({
      id: "t1",
      messages: [
        { id: "m1", role: "user", parts: [{ type: "text", text: "Crée le dossier Dupont c/ Martin." }] },
        {
          id: "m2",
          role: "assistant",
          parts: [
            {
              type: "tool-creer_dossier",
              toolCallId: "w1",
              state: "approval-responded",
              input: { title: "Dupont c/ Martin" },
              approval: { id: "ap1", approved: true },
            },
          ],
        },
      ],
    });

    await runAgentRoute(r, res, ctx, { dataDir: tmpdir() });
    await vi.waitFor(() => expect(ctx.cases.create).toHaveBeenCalledTimes(1));
    const stopped = makeRes();
    await runAgentStopRoute(makeReq({ streamId: streamIdOf(res) }), stopped, ctx);
    // La réponse à « Arrêter » attend l'écriture lancée et la compte.
    expect(created).toBe(true);
    expect(statusOf(stopped)).toBe(200);
    expect((stopped.json as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toEqual({
      stopped: true,
      finishedActions: 1,
      actions: [{ toolCallId: "w1", toolName: "creer_dossier", outcome: "succeeded" }],
    });
    await body();

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled" }));
  });

  const approvedDossierTurn = () =>
    makeReq({
      id: "t1",
      messages: [
        { id: "m1", role: "user", parts: [{ type: "text", text: "Crée le dossier Dupont c/ Martin." }] },
        {
          id: "m2",
          role: "assistant",
          parts: [
            {
              type: "tool-creer_dossier",
              toolCallId: "w1",
              state: "approval-responded",
              input: { title: "Dupont c/ Martin" },
              approval: { id: "ap1", approved: true },
            },
          ],
        },
      ],
    });

  it("« Arrêter » pendant une écriture validée qui échoue : rapportée « failed », jamais comptée comme menée à son terme", async () => {
    modelHolder.current = new MockLanguageModelV3({
      doStream: () => Promise.resolve({ stream: simulateReadableStream({ chunks: slowChunks(), chunkDelayInMs: 20 }) as never }),
    });
    const ctx = makePraxiaCtx();
    ctx.cases.create.mockImplementation((() =>
      new Promise((_resolve, reject) => setTimeout(() => reject(new Error("base indisponible")), 200))) as never);
    const { res, body } = makeStreamRes();

    await runAgentRoute(approvedDossierTurn(), res, ctx, { dataDir: tmpdir() });
    await vi.waitFor(() => expect(ctx.cases.create).toHaveBeenCalledTimes(1));
    const stopped = makeRes();
    await runAgentStopRoute(makeReq({ streamId: streamIdOf(res) }), stopped, ctx);
    await body();

    expect((stopped.json as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toEqual({
      stopped: true,
      finishedActions: 0,
      actions: [{ toolCallId: "w1", toolName: "creer_dossier", outcome: "failed" }],
    });
  });

  it("arrêt avant l'exécution de l'écriture validée : elle n'est jamais lancée", async () => {
    mockModel([textStep("a", "Réponse.")]);
    const ctx = makePraxiaCtx();
    const { res } = makeStreamRes();
    // Connexion déjà fermée, avant les en-têtes : le tour est arrêté avant que le SDK exécute l'outil approuvé.
    Object.assign(res, { headersSent: false, destroyed: true });

    await runAgentRoute(approvedDossierTurn(), res, ctx, { dataDir: tmpdir() });
    await vi.waitFor(() => expect(ctx.audit.log).toHaveBeenCalled(), { timeout: 2000 });

    expect(ctx.cases.create).not.toHaveBeenCalled();
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled" }));
  });

  it("un tour en erreur écrit une entrée d'audit status « error »", async () => {
    modelHolder.current = new MockLanguageModelV3({
      doStream: () => Promise.reject(new Error("panne fournisseur")),
    });
    const ctx = makePraxiaCtx();
    ctx.cases.get.mockResolvedValue({ id: "seed-case-0190", jurisdiction_id: "FR" });
    const { res, body } = makeStreamRes();

    await runAgentRoute(req(), res, ctx, { dataDir: tmpdir() });
    await body();

    expect(ctx.audit.log).toHaveBeenCalledTimes(1);
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action_type: "chat", case_file_id: "seed-case-0190", status: "error" }),
    );
  });
});

describe("runAgentRoute — lot 4 : dates lues dans les pièces, pseudo-appels, réponse vide", () => {
  const usage = {
    inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 5, text: 5, reasoning: undefined },
  };
  const finish = (unified: "stop" | "tool-calls") => ({
    type: "finish" as const,
    finishReason: { unified, raw: undefined },
    usage,
  });
  const textStep = (id: string, text: string) => [
    { type: "stream-start" as const, warnings: [] },
    { type: "text-start" as const, id },
    { type: "text-delta" as const, id, delta: text },
    { type: "text-end" as const, id },
    finish("stop"),
  ];
  const searchStep = [
    { type: "stream-start" as const, warnings: [] },
    {
      type: "tool-call" as const,
      toolCallId: "call-s",
      toolName: "chercher_dans_ce_dossier",
      input: JSON.stringify({ query: "date de l'audience" }),
    },
    finish("tool-calls"),
  ];

  function mockModel(steps: unknown[][]) {
    let i = 0;
    const model = new MockLanguageModelV3({
      doStream: () =>
        Promise.resolve({
          stream: simulateReadableStream({ chunks: steps[i++] ?? textStep("x", "…") }) as never,
        }),
    });
    modelHolder.current = model;
    return model;
  }

  function makeStreamRes() {
    const out = new PassThrough();
    const chunks: string[] = [];
    out.on("data", (c: Buffer) => chunks.push(c.toString("utf8")));
    const done = new Promise<void>((resolve) => out.on("end", resolve));
    const res = Object.assign(out, { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() });
    return { res: res as unknown as Response, body: async () => (await done, chunks.join("")) };
  }

  const CASE_ID = "00000000-aaaa-aaaa-aaaa-000000000001";
  const ask = (text: string, caseId: string | null = CASE_ID) =>
    makeReq({
      id: "t1",
      ...(caseId ? { caseId } : {}),
      messages: [{ id: "m1", role: "user", parts: [{ type: "text", text }] }],
    });

  /** Fiche sans échéance ; la convocation (pièce) porte la date d'audience. */
  function ctxWithConvocation() {
    const ctx = makePraxiaCtx();
    const retrieve = vi.fn().mockResolvedValue([
      {
        documentId: "doc-conv",
        sourceLabel: "convocation-cph.txt",
        pageRange: undefined,
        headingPath: [],
        snippet: "Vous êtes convoqué à l'audience du mardi 19 janvier 2027 à 14 h 30.",
        score: 1,
      },
    ]);
    return Object.assign(ctx, { caseDocumentEvidence: { retrieve } });
  }

  beforeEach(() => {
    streamTextMock.mockReset();
    streamTextMock.mockImplementation(((cfg: unknown) => realAi.streamText?.(cfg)) as never);
  });

  it("F-1 : question de date en portée affaire → recherche dans les pièces faite par le serveur avant la réponse", async () => {
    // Le modèle répond en texte dès le premier pas (ce que fait un fournisseur qui ignore `toolChoice`, #546).
    const model = mockModel([
      textStep("b", "L'audience est fixée au mardi 19 janvier 2027 à 14 h 30 [Pièce: convocation-cph.txt]."),
    ]);
    const { res, body } = makeStreamRes();

    await runAgentRoute(ask("Quelle est la date de l'audience et devant quelle juridiction ?"), res, ctxWithConvocation(), {
      dataDir: tmpdir(),
    });
    const sse = await body();

    expect(model.doStreamCalls).toHaveLength(1);
    // L'extrait de la convocation est déjà dans le prompt du premier (et seul) appel au modèle.
    expect(JSON.stringify(model.doStreamCalls[0]?.prompt)).toContain("19 janvier 2027");
    expect(sse).toContain("19 janvier 2027");
    expect(sse).not.toContain("non trouvé");
  });

  it("F-1 : l'outil échoue → la réponse part quand même, un seul appel au modèle", async () => {
    const model = mockModel([textStep("b", "Je n'ai pas trouvé la date de l'audience dans les pièces.")]);
    const { res, body } = makeStreamRes();
    const ctx = ctxWithConvocation();
    ctx.caseDocumentEvidence.retrieve.mockRejectedValue(new Error("index indisponible"));

    await runAgentRoute(ask("Quelle est la date de l'audience ?"), res, ctx, { dataDir: tmpdir() });
    const sse = await body();

    expect(model.doStreamCalls).toHaveLength(1);
    expect(sse).toContain("Je n'ai pas trouvé la date de l'audience");
  });

  it("F-1 : question sans date → pas de recherche forcée", async () => {
    const model = mockModel([textStep("a", "Le salaire est de 2 850 € brut [Pièce: lettre.txt].")]);
    const { res, body } = makeStreamRes();
    await runAgentRoute(ask("Quel est le montant du salaire de mon client ?"), res, makePraxiaCtx(), { dataDir: tmpdir() });
    await body();
    expect(model.doStreamCalls[0]?.toolChoice).not.toEqual({ type: "required" });
  });

  it("F-1 : question de date sans affaire ouverte → pas de recherche forcée", async () => {
    const model = mockModel([textStep("a", "Aucune affaire n'est ouverte.")]);
    const { res, body } = makeStreamRes();
    await runAgentRoute(ask("Quand est l'audience ?", null), res, makePraxiaCtx(), { dataDir: tmpdir() });
    await body();
    expect(model.doStreamCalls[0]?.toolChoice).not.toEqual({ type: "required" });
  });

  it("F-2 : pseudo-appel textuel → relance qui exécute l'outil nommé ; le texte brut n'est jamais envoyé", async () => {
    const model = mockModel([
      textStep("a", "Je vais chercher les montants… [appel chercher_dans_ce_dossier]"),
      searchStep,
      textStep("b", "Aucun montant de dommages et intérêts n'est chiffré dans la convocation [Pièce: convocation-cph.txt]."),
    ]);
    const { res, body } = makeStreamRes();

    await runAgentRoute(ask("Quel est le montant des dommages et intérêts demandés ?"), res, ctxWithConvocation(), {
      dataDir: tmpdir(),
    });
    const sse = await body();

    expect(model.doStreamCalls).toHaveLength(3);
    expect(model.doStreamCalls[1]?.toolChoice).toEqual({ type: "required" });
    expect((model.doStreamCalls[1]?.tools ?? []).map((t) => t.name)).toEqual(["chercher_dans_ce_dossier"]);
    expect(sse).not.toContain("[appel");
    expect(sse).toContain("chiffré");
    expect(sse).not.toContain("no_answer");
  });

  it("F-2 : le tour finit sans réponse → erreur « no_answer » visible, jamais de bulle vide", async () => {
    mockModel([
      textStep("a", "Je vais chercher les montants… [appel chercher_dans_ce_dossier]"),
      textStep("b", "[appel chercher_dans_ce_dossier]"),
    ]);
    const { res, body } = makeStreamRes();

    await runAgentRoute(ask("Quel est le montant des dommages et intérêts demandés ?"), res, ctxWithConvocation(), {
      dataDir: tmpdir(),
    });
    const sse = await body();

    expect(sse).not.toContain("[appel");
    expect(sse).toContain('"type":"error"');
    expect(sse).toContain("no_answer");
  });

  it("F-4 : délai légal sans bibliothèque et sans avertissement → avertissement ajouté", async () => {
    mockModel([textStep("a", "Le délai pour contester un licenciement est de deux mois.")]);
    const { res, body } = makeStreamRes();
    await runAgentRoute(ask("Quel est le délai pour contester un licenciement ?", null), res, makePraxiaCtx(), {
      dataDir: tmpdir(),
    });
    const sse = await body();
    expect(sse).toContain("Source non vérifiée dans la bibliothèque : à confirmer.");
  });

  it("lot 5 F-1 : indemnité chiffrée par formule, sans bibliothèque → avertissement ajouté (question sans « délai »)", async () => {
    mockModel([
      textStep("a", "Aucun montant n'est demandé. Indemnité légale : 1/3 de mois par année → ~9 900 €. Les dommages et intérêts sont sans formule légale."),
    ]);
    const { res, body } = makeStreamRes();
    await runAgentRoute(ask("Quel est le montant des dommages et intérêts demandés ?", null), res, makePraxiaCtx(), {
      dataDir: tmpdir(),
    });
    const sse = await body();
    expect(sse).toContain("Source non vérifiée dans la bibliothèque : à confirmer.");
  });

  it("citations : le flux rejoué par /resume est le flux masqué (aucune valeur brute)", async () => {
    mockModel([textStep("a", "La majoration est de 10 % puis 20 %, voir l'arrêt Constant, Cass. soc. 22 avr. 1980.")]);
    const { res, body } = makeStreamRes();
    await runAgentRoute(ask("Quelle majoration ?", null), res, makePraxiaCtx(), { dataDir: tmpdir() });
    const live = await body();
    const header = (res.setHeader as unknown as ReturnType<typeof vi.fn>).mock.calls.find(
      (c) => c[0] === "x-resumable-stream-id",
    );
    const streamId = String(header?.[1]);
    expect(live).toContain("[non trouvé dans la bibliothèque]");

    const replay = makeStreamRes();
    const resumeReq = { ...makeReq({}), query: { streamId } } as unknown as Request;
    await runAgentResumeRoute(resumeReq, replay.res, makePraxiaCtx());
    const replayed = await replay.body();
    expect(replayed).toContain("[non trouvé dans la bibliothèque]");
    for (const raw of [live, replayed]) expect(raw).not.toMatch(/10 %|20 %|Constant|1980/);
  });

  it("F-4 : avertissement déjà présent → pas de doublon", async () => {
    mockModel([
      textStep("a", "Délai à vérifier : 12 mois (art. L1471-1). Source non vérifiée dans la bibliothèque : à confirmer."),
    ]);
    const { res, body } = makeStreamRes();
    await runAgentRoute(ask("Quel est le délai pour contester un licenciement ?", null), res, makePraxiaCtx(), {
      dataDir: tmpdir(),
    });
    const sse = await body();
    expect(sse.match(/Source non vérifiée/g)).toHaveLength(1);
  });
});

describe("runAgentRoute — PRAXIA_DISABLE_WEB_TOOLS (banc procès)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  function capture(): { get: () => { tools?: Record<string, unknown> } } {
    let captured: { tools?: Record<string, unknown> } = {};
    streamTextMock.mockImplementation(((cfg: { tools?: Record<string, unknown> }) => {
      captured = cfg;
      throw new Error("captured");
    }) as never);
    return { get: () => captured };
  }
  const corps = { messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Bonjour" }] }], capabilities: { webSearch: true } };

  it("variable posée : ni rechercher_web ni outil MCP, aucun serveur MCP lancé", async () => {
    vi.stubEnv("PRAXIA_DISABLE_WEB_TOOLS", "1");
    loadMcpToolsMock.mockResolvedValue({ tools: { outil_mcp_distant: { description: "x" } }, close: closeSpy });
    const cap = capture();
    await expect(runAgentRoute(makeReq(corps), makeRes(), makePraxiaCtx(), { dataDir: tmpdir() })).rejects.toThrow("captured");
    const noms = Object.keys(cap.get().tools ?? {});
    expect(noms).not.toContain("rechercher_web");
    expect(noms).not.toContain("outil_mcp_distant");
    expect(loadMcpToolsMock).not.toHaveBeenCalled();
  });

  it("variable absente : rechercher_web (toggle ON) et outils MCP présents", async () => {
    vi.stubEnv("PRAXIA_DISABLE_WEB_TOOLS", "");
    loadMcpToolsMock.mockResolvedValue({ tools: { outil_mcp_distant: { description: "x" } }, close: closeSpy });
    const cap = capture();
    await expect(runAgentRoute(makeReq(corps), makeRes(), makePraxiaCtx(), { dataDir: tmpdir() })).rejects.toThrow("captured");
    const noms = Object.keys(cap.get().tools ?? {});
    expect(noms).toContain("rechercher_web");
    expect(noms).toContain("outil_mcp_distant");
  });
});

// Revue PR #646 (point 4) : la route agent, moteur EN LIGNE du cabinet et VRAI modèle construit sur sa config ;
// détecteur de noms en panne → aucune requête ne part vers le fournisseur.
describe("runAgentRoute — moteur en ligne, détecteur en panne", () => {
  afterEach(() => {
    modelHolder.factory = undefined;
    vi.unstubAllGlobals();
  });

  it("aucun appel au fournisseur, le tour échoue", async () => {
    const { setGlinerDetector } = await import("@praxia/pii-detector");
    const actual = await vi.importActual<typeof AgentModelModule>("../../../src/api/v1/praxia/agent/model");
    setGlinerDetector({ detect: () => Promise.reject(new Error("GLiNER indisponible")) });
    const fetchSpy = vi.fn(() => Promise.reject(new Error("ne doit jamais partir")));
    vi.stubGlobal("fetch", fetchSpy);
    modelHolder.factory = (cfg) => actual.createAgentModel(cfg as Parameters<typeof actual.createAgentModel>[0]);
    streamTextMock.mockReset();
    streamTextMock.mockImplementation(((cfg: unknown) => realAi.streamText?.(cfg)) as never);

    const ctx = makePraxiaCtx();
    const settings = {
      mode: "online" as const,
      provider: "openrouter" as const,
      modelId: "qwen/qwen3.8-27b",
      apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
      consentAt: "2026-11-14T10:00:00.000Z",
      consentVersion: 2,
      acks: ["understood" as const, "openrouter_zdr_only" as const],
      updatedAt: "2026-11-14T10:00:00.000Z",
    };
    Object.assign(ctx, { aiModelSettings: { get: () => settings, set: vi.fn() } });
    const out = new PassThrough();
    const chunks: string[] = [];
    out.on("data", (c: Buffer) => chunks.push(c.toString("utf8")));
    const done = new Promise<void>((resolve) => out.on("end", resolve));
    const res = Object.assign(out, { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() }) as unknown as Response;
    const req = makeReq({ id: "t1", messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "Dossier de Paul Lemarchand" }] }] });
    try {
      await runAgentRoute(req, res, ctx, { dataDir: tmpdir() });
      await done;
    } finally {
      setGlinerDetector(null);
    }
    expect(modelHolder.lastCfg).toMatchObject({ kind: "online", providerId: "openrouter" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(chunks.join("")).toContain('"type":"error"');
  });
});
