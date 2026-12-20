// Plan 03 (b) 2/2, côté client : `documents:batchGet` part avec une clé d'œuvre ou de version (`{ id }`) ; repli
// `GET /v1/document/:id` (`readDocument`) pour un serveur plus ancien. Une clé mal formée (texte libre) ne part jamais.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setGlinerDetector } from "@praxia/pii-detector";
import type { LegalApiConfig } from "../../src/legal-remote/config";
import { createRemoteNavigation } from "../../src/legal-remote/navigation";

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

let server: Server;
let baseUrl: string;
const seen: Array<{ method: string; url: string; body: string }> = [];
let script: Array<{ status: number; body?: unknown }> = [];

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      seen.push({ method: req.method ?? "", url: req.url ?? "", body: Buffer.concat(chunks).toString("utf8") });
      const step = script[Math.min(seen.length - 1, script.length - 1)]!;
      res.writeHead(step.status, { "content-type": "application/json" });
      res.end(JSON.stringify(step.body ?? {}));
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
  seen.length = 0;
  script = [];
});

const config = (): LegalApiConfig => ({
  baseUrl,
  host: "127.0.0.1",
  token: { get: () => Promise.resolve("pla1.test.fake-token-value.sig"), invalidate: () => undefined },
});
const nav = () => createRemoteNavigation({ config: config(), sleep: () => Promise.resolve() });

const KEY = "ja:DTA_2621601_20261101";
const READ_OK = {
  baseVersion: "b1", id: KEY, legifranceId: null, citation: "TA Cergy-Pontoise, 2026-11-01, n° 2621601", title: "TA Cergy-Pontoise",
  articleNumber: null, versionDate: null, state: "vigueur", notice: null,
  url: "https://opendata.justice-administrative.fr/recherche/shareFile/DTA_2621601_20261101",
  source: { kind: "server-bases", url: "https://opendata.justice-administrative.fr/recherche/shareFile/DTA_2621601_20261101" },
  text: "Excès de pouvoir.", truncated: false,
};

describe("documents:batchGet par clé", () => {
  it("la clé part telle quelle, à côté des identifiants officiels", async () => {
    script = [{ status: 200, body: { baseVersion: "b1", documents: [], notFound: [KEY] } }];
    const res = await nav().getDocuments([{ id: KEY }, { scheme: "legiarti", value: "LEGIARTI000006900848" }]);
    expect(res.ok).toBe(true);
    expect(JSON.parse(seen[0]!.body)).toEqual({ jurisdiction: "FR", ids: [{ id: KEY }, { scheme: "legiarti", value: "LEGIARTI000006900848" }] });
  });

  it("clé mal formée (texte libre) ⇒ refusée sans envoi", async () => {
    for (const id of ["Jean Dupont", "dossier:Dupont", ""]) {
      expect(await nav().getDocuments([{ id }]), id).toEqual({ ok: false, error: "invalid_request" });
    }
    expect(seen).toHaveLength(0);
  });
});

describe("readDocument (repli GET /v1/document/:id)", () => {
  it("lit la clé par GET ; 404 not_found ⇒ not_found", async () => {
    script = [{ status: 200, body: READ_OK }];
    expect(await nav().readDocument!(KEY)).toEqual({ ok: true, data: READ_OK });
    expect(seen[0]).toMatchObject({ method: "GET", url: `/v1/document/${encodeURIComponent(KEY)}` });
    seen.length = 0;
    script = [{ status: 404, body: { error: "not_found", message: "x" } }];
    expect(await nav().readDocument!(KEY)).toEqual({ ok: false, error: "not_found" });
  });

  it("clé mal formée ⇒ refusée sans envoi", async () => {
    expect(await nav().readDocument!("Jean Dupont")).toEqual({ ok: false, error: "invalid_request" });
    expect(seen).toHaveLength(0);
  });
});
