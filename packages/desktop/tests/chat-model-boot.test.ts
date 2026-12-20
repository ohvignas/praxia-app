import { describe, expect, it, vi } from "vitest";

import { ensureChatModelAtBoot, fetchEffectiveChatMode } from "../electron/chat-model-boot";

describe("ensureChatModelAtBoot", () => {
  it("mode en ligne + modèle absent → aucun pull", async () => {
    const install = vi.fn(async () => undefined);
    const result = await ensureChatModelAtBoot({
      env: {},
      selectedModelId: "qwen3.5:4b",
      fetchEffectiveMode: async () => "online",
      install,
    });
    expect(install).not.toHaveBeenCalled();
    expect(result).toBe("skipped-online");
  });

  it("mode local + modèle absent → pull comme aujourd'hui", async () => {
    const install = vi.fn(async () => undefined);
    const result = await ensureChatModelAtBoot({
      env: {},
      selectedModelId: "qwen3.5:4b",
      fetchEffectiveMode: async () => "local",
      install,
    });
    expect(install).toHaveBeenCalledWith("qwen3.5:4b");
    expect(result).toBe("installed");
  });

  it("aucun modèle choisi (onboarding en cours) → rien, sans interroger le backend", async () => {
    const install = vi.fn(async () => undefined);
    const fetchEffectiveMode = vi.fn(async () => "local" as const);
    const result = await ensureChatModelAtBoot({ env: {}, selectedModelId: null, fetchEffectiveMode, install });
    expect(install).not.toHaveBeenCalled();
    expect(fetchEffectiveMode).not.toHaveBeenCalled();
    expect(result).toBe("skipped-no-choice");
  });

  it("PRAXIA_SKIP_CHAT_MODEL_PULL=1 → aucun pull, même en local (garde-fou d'essai)", async () => {
    const install = vi.fn(async () => undefined);
    const result = await ensureChatModelAtBoot({
      env: { PRAXIA_SKIP_CHAT_MODEL_PULL: "1" },
      selectedModelId: "qwen3.5:4b",
      fetchEffectiveMode: async () => "local",
      install,
    });
    expect(install).not.toHaveBeenCalled();
    expect(result).toBe("skipped-env");
  });

  it("mode inconnu (réglages illisibles) → aucun pull : jamais 4 Go sans certitude du mode local", async () => {
    const install = vi.fn(async () => undefined);
    const result = await ensureChatModelAtBoot({
      env: {},
      selectedModelId: "qwen3.5:4b",
      fetchEffectiveMode: async () => {
        throw new Error("HTTP 500");
      },
      install,
    });
    expect(install).not.toHaveBeenCalled();
    expect(result).toBe("skipped-unknown");
  });
});

describe("fetchEffectiveChatMode", () => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("lit `effective` sur la route des réglages IA, avec le jeton bridge", async () => {
    const fetchFn = vi.fn(async (_url: string, _init?: RequestInit) => json(200, { mode: "online", effective: "online", hasKey: true }));
    await expect(fetchEffectiveChatMode({ port: 3001, bridgeToken: "tok", fetchFn })).resolves.toBe("online");
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("http://127.0.0.1:3001/v1/settings/ai-model");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("HTTP en erreur → lève (mode inconnu, donc pas de pull)", async () => {
    const fetchFn = vi.fn(async () => json(401, { error: "unauthorized" }));
    await expect(fetchEffectiveChatMode({ port: 3001, bridgeToken: "tok", fetchFn })).rejects.toThrow("HTTP 401");
  });

  it("champ `effective` absent ou invalide → lève", async () => {
    const fetchFn = vi.fn(async () => json(200, { mode: "local" }));
    await expect(fetchEffectiveChatMode({ port: 3001, bridgeToken: "tok", fetchFn })).rejects.toThrow("effective");
  });
});
