import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { OllamaClient } from "../src/ollama-client.js";

/**
 * « Arrêter » sur un chat sans flux : le vrai `fetch` reçoit le signal et coupe la connexion vers Ollama (un faux
 * serveur HTTP local qui ne répond jamais). Le signal ne part jamais dans le corps JSON.
 */
let server: Server;
let baseUrl: string;
let received: { body: string; closed: Promise<void> }[];

beforeEach(async () => {
  received = [];
  server = createServer((req: IncomingMessage) => {
    let body = "";
    const closed = new Promise<void>((resolve) => req.socket.once("close", () => resolve()));
    req.on("data", (c: Buffer) => (body += c.toString("utf8")));
    req.on("end", () => received.push({ body, closed }));
    // Aucune réponse : seul l'arrêt du client termine l'échange.
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function stopDuring(call: (c: OllamaClient, signal: AbortSignal) => Promise<unknown>) {
  const controller = new AbortController();
  const pending = call(new OllamaClient({ baseUrl }), controller.signal);
  await expect.poll(() => received.length).toBe(1);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  // La connexion est réellement fermée côté serveur : Ollama arrête la génération.
  await received[0]!.closed;
  return JSON.parse(received[0]!.body) as Record<string, unknown>;
}

describe("OllamaClient.chat : arrêt", () => {
  it("le signal passé à chat() coupe la requête en cours", async () => {
    const body = await stopDuring((c, signal) => c.chat({ model: "m", messages: [] }, { signal }));
    expect(body).toMatchObject({ model: "m", stream: false });
    expect(body).not.toHaveProperty("signal");
  });

  it("un signal glissé dans les options coupe aussi la requête et ne part pas dans le corps", async () => {
    const body = await stopDuring((c, signal) => c.chat({ model: "m", messages: [], signal } as never));
    expect(body).not.toHaveProperty("signal");
  });
});
