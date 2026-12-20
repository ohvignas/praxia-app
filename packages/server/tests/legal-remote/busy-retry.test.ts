// Serveur juridique occupé (429 + `retry-after`) : un seul nouvel essai, borné à quelques secondes, puis « bibliothèque occupée ».
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setGlinerDetector } from "@praxia/pii-detector";
import { createRemoteLegalLibrary, remoteLegalErrorMessage } from "../../src/legal-remote/client";
import type { LegalApiConfig } from "../../src/legal-remote/config";
import { prepareLegalQuery, type PreparedQuery } from "../../src/legal-remote/prepare-query";
import { createRemoteDocumentReader } from "../../src/legal-remote/read-document";
import { onlineLibraryMessage } from "../../src/api/v1/praxia/legal-library/online";

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

const SEARCH_OK = { baseVersion: "2026-11-15", semantic: "fts-only", hits: [] };

let server: Server;
let baseUrl: string;
let calls = 0;
/** Réponses successives du faux serveur : statut et en-têtes ; au-delà, la dernière est répétée. */
let script: Array<{ status: number; headers?: Record<string, string>; body?: unknown }> = [];

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    req.resume();
    req.on("end", () => {
      const step = script[Math.min(calls, script.length - 1)]!;
      calls += 1;
      if (step.status === 0) return; // ne répond jamais
      res.writeHead(step.status, { "content-type": "application/json", ...(step.headers ?? {}) });
      res.end(JSON.stringify(step.body ?? { error: "rate_limited" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  calls = 0;
  script = [];
});

const config = (): LegalApiConfig => ({
  baseUrl,
  host: "127.0.0.1",
  token: { get: () => Promise.resolve("pla1.test.fake-token-value.sig"), invalidate: () => undefined },
});
const waits: number[] = [];
const sleep = (ms: number): Promise<void> => {
  waits.push(ms);
  return Promise.resolve();
};
beforeEach(() => {
  waits.length = 0;
});
const busy = (retryAfter?: string) => ({ status: 429, ...(retryAfter === undefined ? {} : { headers: { "retry-after": retryAfter } }) });

async function query(): Promise<PreparedQuery> {
  const p = await prepareLegalQuery("faute grave");
  if (!p.ok) throw new Error("prepare failed");
  return p.query;
}

describe("recherche : serveur occupé", () => {
  it("429 avec retry-after court : attend, réessaie une fois, puis réussit", async () => {
    script = [busy("2"), { status: 200, body: SEARCH_OK }];
    const res = await createRemoteLegalLibrary({ config: config(), sleep }).search(await query());
    expect(res.ok).toBe(true);
    expect(calls).toBe(2);
    expect(waits).toEqual([2000]);
  });

  it("encore occupé après le nouvel essai : busy, deux appels seulement", async () => {
    script = [busy("1")];
    expect(await createRemoteLegalLibrary({ config: config(), sleep }).search(await query())).toEqual({ ok: false, error: "busy" });
    expect(calls).toBe(2);
  });

  it.each<[string, string | undefined, { retryAfterSec?: number }]>([
    ["sans retry-after", undefined, {}],
    // Le délai lisible (45 s) est rendu pour être dit à l'avocat ; illisible ou nul, il n'est pas inventé.
    ["retry-after trop long (quota de la minute)", "45", { retryAfterSec: 45 }],
    ["retry-after illisible", "Wed, 21 Oct 2026 07:28:00 GMT", {}],
    ["retry-after nul", "0", {}],
  ])("%s : aucun nouvel essai", async (_label, value, delay) => {
    script = [busy(value), { status: 200, body: SEARCH_OK }];
    expect(await createRemoteLegalLibrary({ config: config(), sleep }).search(await query())).toEqual({ ok: false, error: "rate_limited", ...delay });
    expect(calls).toBe(1);
    expect(waits).toEqual([]);
  });

  it("pas de nouvel essai si le temps déjà écoulé plus l'attente dépasse le délai total : busy", async () => {
    script = [busy("1"), { status: 200, body: SEARCH_OK }];
    // Horloge : 1,5 s écoulées au retour du premier 429 ; 1,5 + 1 ≥ 2 s.
    let t = 0;
    const now = () => (t += 750);
    expect(await createRemoteLegalLibrary({ config: config(), sleep, now, timeoutMs: 2_000 }).search(await query())).toEqual({
      ok: false,
      error: "busy",
    });
    expect(calls).toBe(1);
  });

  it("le nouvel essai n'a que le reste du délai total (pas un délai neuf)", async () => {
    // Après le 429, le serveur ne répond plus : la recherche s'arrête au délai total, attente comprise.
    script = [busy("1"), { status: 0 }];
    const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const started = Date.now();
    expect(await createRemoteLegalLibrary({ config: config(), sleep: realSleep, timeoutMs: 1_600 }).search(await query())).toEqual({
      ok: false,
      error: "timeout",
    });
    expect(Date.now() - started).toBeLessThan(2_200);
  });

  it("401 puis 429 court : une relecture du jeton et un nouvel essai, au plus trois appels", async () => {
    script = [{ status: 401, body: { error: "unauthorized" } }, busy("1"), { status: 200, body: SEARCH_OK }];
    const res = await createRemoteLegalLibrary({ config: config(), sleep }).search(await query());
    expect(res.ok).toBe(true);
    expect(calls).toBe(3);
  });
});

describe("lecture d'article : serveur occupé", () => {
  it("429 avec retry-after court : un seul nouvel essai", async () => {
    script = [busy("1"), { status: 404, body: { error: "not_found" } }];
    expect(await createRemoteDocumentReader({ config: config(), sleep })("LEGIARTI000006901112")).toEqual({ ok: false, error: "not_found" });
    expect(calls).toBe(2);
    expect(waits).toEqual([1000]);
  });

  it("toujours occupé : busy", async () => {
    script = [busy("1")];
    expect(await createRemoteDocumentReader({ config: config(), sleep })("LEGIARTI000006901112")).toEqual({ ok: false, error: "busy" });
    expect(calls).toBe(2);
  });
});

describe("message « bibliothèque occupée »", () => {
  it("busy : l'agent et l'écran disent que la bibliothèque est occupée, sans détail technique", () => {
    expect(remoteLegalErrorMessage("busy")).toContain("occupée");
    expect(onlineLibraryMessage("busy")).toContain("occupée");
    expect(onlineLibraryMessage("busy")).not.toMatch(/429|HTTP|retry|jeton|token|avocat/i);
  });

  it("rate_limited (quota, ou jeton refusé par le portail) ne se dit pas « occupée »", () => {
    expect(remoteLegalErrorMessage("rate_limited")).not.toContain("occupée");
    expect(onlineLibraryMessage("rate_limited")).not.toContain("occupée");
  });
});
