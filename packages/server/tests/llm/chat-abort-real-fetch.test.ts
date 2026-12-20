import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setGlinerDetector } from "@praxia/pii-detector";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { OpenAiCompatLlmClient } from "../../src/llm/openai-compat-llm-client.js";
import { OllamaLlmClient } from "../../src/ollama/llm-client.js";

/**
 * « Arrêter » sur un appel du modèle SANS flux (recherche approfondie, préparation) : le vrai `fetch` reçoit le signal
 * et la connexion vers le fournisseur se ferme. Faux serveur HTTP local qui reçoit la requête et ne répond jamais.
 */
let server: Server;
let baseUrl: string;
let received: { url: string; body: string; closed: Promise<void> }[];

beforeEach(async () => {
  setGlinerDetector({ detect: () => Promise.resolve([]) });
  received = [];
  server = createServer((req: IncomingMessage) => {
    let body = "";
    const closed = new Promise<void>((resolve) => req.socket.once("close", () => resolve()));
    req.on("data", (c: Buffer) => (body += c.toString("utf8")));
    req.on("end", () => received.push({ url: req.url ?? "", body, closed }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  setGlinerDetector(null);
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function stopDuring(call: (signal: AbortSignal) => Promise<unknown>) {
  const controller = new AbortController();
  const pending = call(controller.signal);
  await expect.poll(() => received.length, { timeout: 5000 }).toBe(1);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await received[0]!.closed;
  return received[0]!;
}

describe("chat sans flux : « Arrêter » coupe la vraie requête", () => {
  it("modèle en ligne (OpenAI-compatible)", async () => {
    // Hôte de la liste fixe (moteur 1) ; le vrai `fetch` est redirigé vers le serveur local du test.
    const client = new OpenAiCompatLlmClient({
      providerId: "mistral",
      baseUrl: "https://api.eu.mistral.ai/v1",
      apiKey: "k",
      modelId: "m",
      fetch: (url, init) => fetch(String(url).replace("https://api.eu.mistral.ai", baseUrl), init),
    });
    const req = await stopDuring((signal) => client.chat({ model: "m", messages: [{ role: "user", content: "Bonjour" }], signal }));
    expect(req.url).toBe("/v1/chat/completions");
    expect(JSON.parse(req.body)).not.toHaveProperty("signal");
  });

  it("modèle local (Ollama)", async () => {
    const client = new OllamaLlmClient({ baseUrl, chatModel: "gemma", embedModel: "bge-m3" });
    const req = await stopDuring((signal) => client.chat({ model: "praxia-local", messages: [{ role: "user", content: "Bonjour" }], signal }));
    expect(req.url).toBe("/api/chat");
    expect(JSON.parse(req.body)).not.toHaveProperty("signal");
  });
});
