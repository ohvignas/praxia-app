import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  makeProductionContext,
  makeProductionPraxiaContext,
  makePraxiaHealthChecker,
} from "../../src/context/production-context.js";
import type { CaseStore } from "../../src/api/v1/praxia/context.js";
import { RoutingLlmClient } from "../../src/llm/routing-llm-client.js";
import { resetOnlineWindows } from "../../src/llm/online-context-window.js";
import { OllamaLlmClient } from "../../src/ollama/llm-client.js";
import { readFileSync } from "node:fs";
import { DEFAULT_CABINET_ID } from "../../src/persistence/schema.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";

// 32-byte key as 64 hex chars (SQLCipher).
const DB_KEY_HEX = "ab".repeat(32);

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-ctx-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe("makeProductionContext", () => {
  it("boots WITHOUT ANYTHINGLLM_API_BASE when PRAXIA_DB_KEY is present (LLM falls back to local Ollama)", () => {
    const env: NodeJS.ProcessEnv = { PRAXIA_DATA_DIR: dataDir, PRAXIA_DB_KEY: DB_KEY_HEX };
    const ctx = makeProductionContext({ env });
    expect(ctx.cases).toBeDefined();
    // Without AnythingLLM the chat engine is the local Ollama client (no network call here).
    expect(ctx.llm).toBeDefined();
    expect(typeof ctx.llm.chat).toBe("function");
  });

  it("throws if PRAXIA_DB_KEY is missing (plus de fallback AnythingLLM)", () => {
    const env: NodeJS.ProcessEnv = { PRAXIA_DATA_DIR: dataDir };
    expect(() => makeProductionContext({ env })).toThrow(/PRAXIA_DB_KEY is required/);
  });

  it("throws if PRAXIA_DATA_DIR is unset", () => {
    const env: NodeJS.ProcessEnv = { PRAXIA_DB_KEY: DB_KEY_HEX };
    expect(() => makeProductionContext({ env })).toThrow(/PRAXIA_DATA_DIR is required/);
  });

  it("returns a context with all required fields", () => {
    const env: NodeJS.ProcessEnv = {
      PRAXIA_DB_KEY: DB_KEY_HEX,
      PRAXIA_DATA_DIR: dataDir,
      PRAXIA_BRIDGE_TOKEN: "x".repeat(40),
    };
    const ctx = makeProductionContext({ env });
    expect(ctx.llm).toBeDefined();
    expect(ctx.pii).toBeDefined();
    expect(ctx.audit).toBeDefined();
    expect(ctx.auth).toBeDefined();
  });

  it("resolveLlm renvoie toujours le client aiguillé Ollama / en ligne (AnythingLLM retiré)", () => {
    const ctx = makeProductionContext({
      env: {
        PRAXIA_DATA_DIR: dataDir,
        PRAXIA_DB_KEY: DB_KEY_HEX,
        ANYTHINGLLM_API_BASE: "http://127.0.0.1:3002/api",
      },
    });
    expect(ctx.llm).toBeInstanceOf(RoutingLlmClient);
    // Local par défaut : fenêtre = num_ctx Ollama.
    expect(ctx.llm.contextWindow?.()).toBe(8192);
  });

  it("le chat des analyses suit le réglage « Modèle en ligne » du cabinet", () => {
    const env = { PRAXIA_DATA_DIR: dataDir, PRAXIA_DB_KEY: DB_KEY_HEX };
    const praxia = makeProductionPraxiaContext({ env });
    const openAi = makeProductionContext({ env, aiModelSettings: praxia.aiModelSettings ?? null });
    // Cases de la fiche OpenRouter cochées : exigées pour le mode en ligne.
    praxia.aiModelSettings?.setProvider?.({
      cabinet_id: DEFAULT_CABINET_ID,
      providerId: "openrouter",
      acks: ["understood", "openrouter_zdr_only"],
    });
    praxia.aiModelSettings?.set({
      cabinet_id: DEFAULT_CABINET_ID,
      mode: "online",
      apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
      consentAt: "2026-11-14T10:00:00.000Z",
    });
    expect(openAi.llm.contextWindow?.()).toBe(500_000);
    expect(openAi.llm.routingDecision?.()).toBe("online");
    // Chat d'affaire (compaction, recherche approfondie) : aiguillé en ligne.
    expect(praxia.chatLlm?.contextWindow?.()).toBe(500_000);
    // R-OM3 : `llm` (mail, agents du constructeur) reste un client Ollama local.
    expect(praxia.llm).toBeInstanceOf(OllamaLlmClient);
    expect(praxia.llm).not.toBeInstanceOf(RoutingLlmClient);
  });

  it.each([
    [false, "https://openrouter.ai/api/v1/endpoints/zdr"],
    [true, "https://eu.openrouter.ai/api/v1/endpoints/zdr"],
  ])("fenêtre réellement lue chez le fournisseur (point d'accès européen : %s)", async (euEndpoint, url) => {
    resetOnlineWindows();
    const fetchMock = vi.fn((_url: string) =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            data: [{ model_id: "qwen/qwen4-35b-a3b", tag: "makora/fp4", context_length: 1_048_576, supported_parameters: ["tools"], status: 0 }],
          }),
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const praxia = makeProductionPraxiaContext({ env: { PRAXIA_DATA_DIR: dataDir, PRAXIA_DB_KEY: DB_KEY_HEX } });
      praxia.aiModelSettings?.setProvider?.({
        cabinet_id: DEFAULT_CABINET_ID,
        providerId: "openrouter",
        acks: ["understood", "openrouter_zdr_only"],
        euEndpoint,
      });
      praxia.aiModelSettings?.set({
        cabinet_id: DEFAULT_CABINET_ID,
        mode: "online",
        apiKey: "sk-or-v1-FAKEFAKEFAKE0000abcd",
        consentAt: "2026-11-14T10:00:00.000Z",
      });
      await praxia.chatLlm?.prepareContextWindow?.();
      expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([url]);
      expect(praxia.chatLlm?.contextWindow?.()).toBe(1_048_576);
    } finally {
      vi.unstubAllGlobals();
      resetOnlineWindows();
    }
  });

  it("R-OM3 : la contextualisation des extraits à l'import est câblée sur le client local", () => {
    const src = readFileSync(join(import.meta.dirname, "../../src/dev-server.ts"), "utf8");
    expect(src).toContain("contextualizerLlm: makeLocalLlmClient(process.env)");
    expect(src).not.toMatch(/contextualizerLlm:\s*openAiCtx\.llm/);
  });

  it("falls back to deny auth when PRAXIA_BRIDGE_TOKEN is whitespace-only", async () => {
    const env: NodeJS.ProcessEnv = {
      PRAXIA_DB_KEY: DB_KEY_HEX,
      PRAXIA_DATA_DIR: dataDir,
      PRAXIA_BRIDGE_TOKEN: "   ",
    };
    const ctx = makeProductionContext({ env });
    expect(await ctx.auth.verifyBearer("anything")).toBeNull();
  });
});

describe("makeProductionPraxiaContext", () => {
  it("boots WITHOUT ANYTHINGLLM_API_BASE when PRAXIA_DB_KEY present (real stores)", () => {
    const env: NodeJS.ProcessEnv = { PRAXIA_DATA_DIR: dataDir, PRAXIA_DB_KEY: DB_KEY_HEX };
    const ctx = makeProductionPraxiaContext({ env });
    expect(ctx.cases).toBeDefined();
    expect(ctx.clients).toBeDefined();
    expect(ctx.clients).not.toBeNull();
  });

  it("resolvePraxiaStores exige PRAXIA_DB_KEY (plus de fallback AnythingLLM)", () => {
    expect(() =>
      makeProductionPraxiaContext({ env: { PRAXIA_DATA_DIR: dataDir } }),
    ).toThrow(/PRAXIA_DB_KEY is required/);
  });

  it("throws if PRAXIA_DATA_DIR is unset", () => {
    const env: NodeJS.ProcessEnv = { PRAXIA_DB_KEY: DB_KEY_HEX };
    expect(() => makeProductionPraxiaContext({ env })).toThrow(/PRAXIA_DATA_DIR is required/);
  });

  it("with PRAXIA_DB_KEY → ctx.cases is SqlCipherCaseStore", () => {
    const env: NodeJS.ProcessEnv = { PRAXIA_DATA_DIR: dataDir, PRAXIA_DB_KEY: DB_KEY_HEX };
    const ctx = makeProductionPraxiaContext({ env });
    expect(ctx.cases).toBeInstanceOf(SqlCipherCaseStore);
  });

  it("falls back to deny auth when PRAXIA_BRIDGE_TOKEN is missing", async () => {
    const env: NodeJS.ProcessEnv = { PRAXIA_DATA_DIR: dataDir, PRAXIA_DB_KEY: DB_KEY_HEX };
    const ctx = makeProductionPraxiaContext({ env });
    expect(await ctx.auth.verifyBearer("anything")).toBeNull();
  });

  it("health.check probes the real encrypted store: ok + non-empty checks when reachable", async () => {
    const env: NodeJS.ProcessEnv = { PRAXIA_DATA_DIR: dataDir, PRAXIA_DB_KEY: DB_KEY_HEX };
    const ctx = makeProductionPraxiaContext({ env });
    const health = await ctx.health.check();
    expect(health.status).toBe("ok");
    expect(health.checks.length).toBeGreaterThan(0);
    const db = health.checks.find((c) => c.name === "db");
    expect(db?.status).toBe("ok");
    expect(health.generated_at).toBeTruthy();
  });
});

describe("makePraxiaHealthChecker", () => {
  it("reports db ok when the store probe succeeds", async () => {
    const cases = {
      complianceCounts: () => Promise.resolve({ total: 0, withJurisdiction: 0 }),
    } as unknown as CaseStore;
    const health = await makePraxiaHealthChecker({ cases }).check();
    expect(health.status).toBe("ok");
    expect(health.checks.some((c) => c.name === "db" && c.status === "ok")).toBe(true);
  });

  it("degrades (never hard-codes ok) when the store probe throws", async () => {
    const cases = {
      complianceCounts: () => Promise.reject(new Error("database is locked")),
    } as unknown as CaseStore;
    const health = await makePraxiaHealthChecker({ cases }).check();
    expect(health.status).toBe("degraded");
    const db = health.checks.find((c) => c.name === "db");
    expect(db?.status).toBe("degraded");
    expect(db?.message ?? "").toContain("database is locked");
  });

  it("degrades when no real DB probe is available (AnythingLLM fallback, no complianceCounts)", async () => {
    const cases = {} as unknown as CaseStore;
    const health = await makePraxiaHealthChecker({ cases }).check();
    expect(health.status).toBe("degraded");
    expect(health.checks.some((c) => c.name === "db" && c.status === "degraded")).toBe(true);
  });
});
