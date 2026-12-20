import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAgentModel } from "../../../src/api/v1/praxia/agent/model";

/**
 * Moteur OpenAI-compatible LOCAL (Ollama /v1) : une redirection (307) n'est jamais suivie, la question ne part pas
 * vers l'adresse désignée. Deux faux serveurs locaux, vrai `fetch` : le premier redirige, le second compte.
 */
let redirector: Server;
let target: Server;
let baseUrl: string;
let targetHits: number;

const listen = async (s: Server): Promise<string> => {
  await new Promise<void>((resolve) => s.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
};

beforeEach(async () => {
  targetHits = 0;
  target = createServer((_req, res) => {
    targetHits += 1;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        id: "x",
        object: "chat.completion",
        created: 0,
        model: "m",
        choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      }),
    );
  });
  const targetUrl = await listen(target);
  redirector = createServer((req, res) => {
    res.writeHead(307, { location: `${targetUrl}${req.url ?? "/"}` });
    res.end();
  });
  baseUrl = await listen(redirector);
});

afterEach(async () => {
  for (const s of [redirector, target]) {
    s.closeAllConnections();
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
});

describe("createAgentModel local : aucune redirection suivie", () => {
  it("un 307 du moteur local est refusé et la cible n'est jamais jointe", async () => {
    const { generateText } = await import("ai");
    const model = createAgentModel({ kind: "local", baseUrl: `${baseUrl}/v1`, modelId: "m" });
    await expect(generateText({ model, prompt: "question confidentielle", maxRetries: 0 })).rejects.toThrow();
    expect(targetHits).toBe(0);
  });
});
