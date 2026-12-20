import { afterEach, describe, expect, it, vi } from "vitest";
import { modelAllowedWithoutWeb, webToolsDisabled } from "../../../src/api/v1/praxia/agent/web-tools-policy";
import { handleHealth } from "../../../src/api/v1/praxia/health";
import { resolveChatBackend } from "../../../src/llm/chat-backend";
import { liveWebSearchTool } from "../../../src/api/v1/praxia/agent/deps-live";
import { makePraxiaMockContext } from "../../../test-fixtures/mock-context.js";

afterEach(() => vi.unstubAllEnvs());

describe("PRAXIA_DISABLE_WEB_TOOLS", () => {
  it("lue strictement : « 1 » seulement", () => {
    expect(webToolsDisabled({ PRAXIA_DISABLE_WEB_TOOLS: "1" })).toBe(true);
    expect(webToolsDisabled({})).toBe(false);
    expect(webToolsDisabled({ PRAXIA_DISABLE_WEB_TOOLS: "0" })).toBe(false);
  });

  it("liste blanche (ONLINE_MODEL_IDS), pas liste noire : search-preview, deep-research, @preset, openrouter/auto refusés", () => {
    for (const m of ["openai/gpt-4o:online", "perplexity/sonar", "openai/gpt-4o-search-preview", "openai/o4-mini-deep-research", "@preset/avocat", "openrouter/auto", "qwen/qwen3.8-27b:online"]) {
      expect(modelAllowedWithoutWeb(m), m).toBe(false);
    }
    for (const m of ["qwen/qwen4-35b-a3b", "qwen/qwen3.8-27b", "qwen/qwen3.6-35b-a3b"]) expect(modelAllowedWithoutWeb(m), m).toBe(true);
  });

  it("/health annonce web_tools « disabled » quand la variable est posée, rien sinon", async () => {
    vi.stubEnv("PRAXIA_DISABLE_WEB_TOOLS", "1");
    const a = await handleHealth(makePraxiaMockContext({ requireAuth: false }));
    expect(a.ok && a.body.web_tools).toBe("disabled");
    vi.stubEnv("PRAXIA_DISABLE_WEB_TOOLS", "");
    const b = await handleHealth(makePraxiaMockContext({ requireAuth: false }));
    expect(b.ok && b.body.web_tools).toBeUndefined();
  });

  it("moteur en ligne par l'env hors liste blanche : refusé quand la variable est posée ; sans elle, inchangé", () => {
    for (const modele of ["openai/gpt-4o:online", "openai/gpt-4o-search-preview", "openrouter/auto", "@preset/x"]) {
      const env = { PRAXIA_AGENT_BASE_URL: "https://openrouter.ai/api/v1", PRAXIA_AGENT_API_KEY: "sk-fake-0000", PRAXIA_AGENT_MODEL: modele };
      expect(() => resolveChatBackend({ cabinet_id: "c", env: { ...env, PRAXIA_DISABLE_WEB_TOOLS: "1" }, store: null }), modele).toThrow(/liste blanche/);
      expect(resolveChatBackend({ cabinet_id: "c", env, store: null }).modelId).toBe(modele);
    }
    const ok = { PRAXIA_AGENT_BASE_URL: "https://openrouter.ai/api/v1", PRAXIA_AGENT_API_KEY: "sk-fake-0000", PRAXIA_AGENT_MODEL: "qwen/qwen3.8-27b", PRAXIA_DISABLE_WEB_TOOLS: "1" };
    expect(resolveChatBackend({ cabinet_id: "c", env: ok, store: null }).modelId).toBe("qwen/qwen3.8-27b");
  });

  it("deps réelles de rechercher_web : refusées quand la variable est posée (défense en profondeur)", () => {
    vi.stubEnv("PRAXIA_DISABLE_WEB_TOOLS", "1");
    const ctx = makePraxiaMockContext({ requireAuth: false });
    expect(() => liveWebSearchTool(ctx, { cabinetId: "c" } as never)).toThrow(/PRAXIA_DISABLE_WEB_TOOLS/);
  });
});
