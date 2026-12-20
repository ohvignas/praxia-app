import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { OllamaClient } from "../src/ollama-client.js";

/**
 * Moteur LOCAL : une redirection (307) d'Ollama n'est jamais suivie. Sinon un processus local qui répond sur le port
 * pourrait renvoyer la question (avec les pièces du dossier) vers une autre adresse. Deux faux serveurs locaux : le
 * premier redirige, le second compte les requêtes reçues.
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
    res.end(JSON.stringify({ models: [], embeddings: [[0]], message: { role: "assistant", content: "x" }, done: true }));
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

describe("OllamaClient : aucune redirection suivie", () => {
  it("chat, flux, embeddings, liste, téléchargement, suppression : refusés, la cible n'est jamais jointe", async () => {
    const client = new OllamaClient({ baseUrl });
    const messages = [{ role: "user" as const, content: "question confidentielle" }];
    await expect(client.chat({ model: "m", messages })).rejects.toThrow();
    await expect(
      (async () => {
        for await (const _ of client.chatStream({ model: "m", messages })) void _;
      })(),
    ).rejects.toThrow();
    await expect(client.embed("bge-m3", "texte")).rejects.toThrow();
    await expect(client.list()).rejects.toThrow();
    await expect(client.pull("m")).rejects.toThrow();
    await expect(client.delete("m")).rejects.toThrow();
    expect(targetHits).toBe(0);
  });
});
