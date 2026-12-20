// « Décisions qui citent cet article » piloté par le serveur (essai réel de la pile, 2026-11-23) : l'app lit
// `GET /health` → `source.navigation.citingDecisions`. Tout autre cas (serveur plus ancien sans le champ, chargement,
// erreur, réponse illisible, délai) ⇒ `false` : le bouton reste masqué. Aucun jeton n'est envoyé à `/health`.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { LegalApiConfig } from "../../src/legal-remote/config";
import { createRemoteNavigation } from "../../src/legal-remote/navigation";

let server: Server;
let baseUrl: string;
const seen: Array<{ method: string; url: string; auth: string | undefined }> = [];
let reply: { status: number; body: string; stall?: boolean } = { status: 200, body: "{}" };

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    seen.push({ method: req.method ?? "", url: req.url ?? "", auth: req.headers.authorization });
    res.writeHead(reply.status, { "content-type": "application/json" });
    if (reply.stall) return void res.write('{"ok":');
    res.end(reply.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  seen.length = 0;
});

const config = (host = "127.0.0.1"): LegalApiConfig => ({
  baseUrl,
  host,
  token: { get: () => Promise.resolve("pla1.test.fake-token-value.sig"), invalidate: () => undefined },
});
const nav = (o: { host?: string; timeoutMs?: number } = {}) =>
  createRemoteNavigation({ config: config(o.host), sleep: () => Promise.resolve(), ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) });
const health = (navigation: unknown) => JSON.stringify({ ok: true, phase: "ready", source: { kind: "server-bases", navigation } });

describe("citingDecisionsAvailable : ce que le serveur annonce dans /health", () => {
  it("annoncé disponible ⇒ true ; GET /health sans jeton", async () => {
    reply = { status: 200, body: health({ citingDecisions: true, toc: true }) };
    expect(await nav().citingDecisionsAvailable()).toBe(true);
    expect(seen).toEqual([{ method: "GET", url: "/health", auth: undefined }]);
  });

  it("annoncé indisponible (base sans visas de décisions) ⇒ false", async () => {
    reply = { status: 200, body: health({ citingDecisions: false, toc: true }) };
    expect(await nav().citingDecisionsAvailable()).toBe(false);
  });

  it("serveur plus ancien (pas de `navigation`) ou en chargement (`source: null`) ⇒ false", async () => {
    reply = { status: 200, body: JSON.stringify({ ok: true, source: { kind: "server-bases" } }) };
    expect(await nav().citingDecisionsAvailable()).toBe(false);
    reply = { status: 200, body: JSON.stringify({ ok: false, phase: "loading", source: null }) };
    expect(await nav().citingDecisionsAvailable()).toBe(false);
  });

  it("erreur, réponse illisible ou délai dépassé ⇒ false, sans exception", async () => {
    reply = { status: 503, body: health({ citingDecisions: true, toc: true }) };
    expect(await nav().citingDecisionsAvailable()).toBe(false);
    reply = { status: 200, body: "pas du json" };
    expect(await nav().citingDecisionsAvailable()).toBe(false);
    reply = { status: 200, body: health({ citingDecisions: "oui" }) };
    expect(await nav().citingDecisionsAvailable()).toBe(false);
    reply = { status: 200, body: "", stall: true };
    expect(await nav({ timeoutMs: 200 }).citingDecisionsAvailable()).toBe(false);
  });

  it("hôte hors liste blanche du pare-feu ⇒ false, rien n'est envoyé", async () => {
    reply = { status: 200, body: health({ citingDecisions: true, toc: true }) };
    expect(await nav({ host: "legal.example.org" }).citingDecisionsAvailable()).toBe(false);
    expect(seen).toEqual([]);
  });
});
