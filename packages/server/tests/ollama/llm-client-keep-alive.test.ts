import { afterEach, describe, expect, it, vi } from "vitest";

import { OllamaLlmClient } from "../../src/ollama/llm-client.js";

function captureBodies(): Array<Record<string, unknown>> {
  const bodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>);
      return Promise.resolve(
        new Response(JSON.stringify({ model: "m", message: { role: "assistant", content: "ok" }, done: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }),
  );
  return bodies;
}

const ask = (client: OllamaLlmClient) => client.chat({ model: "praxia-local", messages: [{ role: "user", content: "x" }] });
const base = { baseUrl: "http://127.0.0.1:11434", chatModel: "m", embedModel: "bge-m3" };

describe("OllamaLlmClient keep_alive", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("par défaut, demande à Ollama de décharger le modèle après 2 min d'inactivité", async () => {
    vi.stubEnv("OLLAMA_KEEP_ALIVE", "");
    const bodies = captureBodies();
    await ask(new OllamaLlmClient(base));
    expect(bodies[0]?.keep_alive).toBe("2m");
  });

  it("respecte OLLAMA_KEEP_ALIVE quand il est posé", async () => {
    vi.stubEnv("OLLAMA_KEEP_ALIVE", "10m");
    const bodies = captureBodies();
    await ask(new OllamaLlmClient(base));
    expect(bodies[0]?.keep_alive).toBe("10m");
  });

  it("l'option keepAlive du constructeur l'emporte sur l'environnement", async () => {
    vi.stubEnv("OLLAMA_KEEP_ALIVE", "10m");
    const bodies = captureBodies();
    await ask(new OllamaLlmClient({ ...base, keepAlive: 0 }));
    expect(bodies[0]?.keep_alive).toBe(0);
  });
});
