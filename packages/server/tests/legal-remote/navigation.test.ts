// Navigation côté app (plan 02 t2, PR 5) : `POST /v1/resolve`, `POST /v1/documents:batchGet`, `POST /v1/search:batch`,
// `GET /v1/document/<id>/citations`. Seuls des termes préparés (`PreparedQuery`) ou des identifiants publics partent ; un
// serveur plus ancien (route inconnue ⇒ 404) ou sans index (503) donne une erreur typée, jamais un résultat faux.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setGlinerDetector } from "@praxia/pii-detector";
import type { LegalApiConfig } from "../../src/legal-remote/config";
import { createRemoteNavigation, navigationErrorMessage } from "../../src/legal-remote/navigation";
import { createRemoteDocumentReader } from "../../src/legal-remote/read-document";
import { prepareLegalQuery, type PreparedQuery } from "../../src/legal-remote/prepare-query";

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

let server: Server;
let baseUrl: string;
const seen: Array<{ method: string; url: string; body: string; auth: string | undefined }> = [];
let script: Array<{ status: number; headers?: Record<string, string>; body?: unknown; stall?: boolean }> = [];

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      seen.push({ method: req.method ?? "", url: req.url ?? "", body: Buffer.concat(chunks).toString("utf8"), auth: req.headers.authorization });
      const step = script[Math.min(seen.length - 1, script.length - 1)]!;
      res.writeHead(step.status, { "content-type": "application/json", ...(step.headers ?? {}) });
      if (step.stall) return void res.write('{"baseVersion":'); // en-têtes envoyés, corps jamais fini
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

const TOKEN = "pla1.test.fake-token-value.sig";
let invalidated = 0;
const config = (): LegalApiConfig => ({
  baseUrl,
  host: "127.0.0.1",
  token: { get: () => Promise.resolve(TOKEN), invalidate: () => void (invalidated += 1) },
});
const nav = () => createRemoteNavigation({ config: config(), sleep: () => Promise.resolve() });

async function prepared(text: string): Promise<PreparedQuery> {
  const p = await prepareLegalQuery(text);
  if (!p.ok) throw new Error(`prepare failed: ${p.reason}`);
  return p.query;
}

const L5 = "LEGIARTI000006900848";
const RESOLVE_OK = { baseVersion: "b1", matches: [{ id: `legi:${L5}`, citation: "C. trav., art. L1234-5", confidence: "exact", notice: null }] };
const GET_OK = { baseVersion: "b1", documents: [], notFound: ["LEGIARTI000000000000"] };
const SEARCH_OK = { baseVersion: "b1", semantic: "fts-only", hits: [] };
const CITATIONS_OK = {
  baseVersion: "b1",
  id: `legi:${L5}`,
  direction: "in",
  truncated: false,
  links: [{ type: "vise", origin: "producer", confidence: 1, target: { id: "judilibre:D1@1", workId: "judilibre:D1", citation: "Cass. soc., 5 mai 2020" } }],
};
const OLD_SERVER = { status: 404, body: { error: "invalid_request" } };

describe("resolve", () => {
  it("envoie la référence préparée (POST, Bearer, juridiction FR) et rend les correspondances", async () => {
    script = [{ status: 200, body: RESOLVE_OK }];
    const res = await nav().resolve(await prepared("article L1234-5 du code du travail"));
    expect(res).toEqual({ ok: true, data: RESOLVE_OK });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: "POST", url: "/v1/resolve", auth: `Bearer ${TOKEN}` });
    expect(JSON.parse(seen[0]!.body)).toEqual({ jurisdiction: "FR", text: "article L1234-5 du code du travail" });
  });

  it("serveur plus ancien (route inconnue) ⇒ unsupported ; sans index (503) ⇒ not_ready ; réponse hors contrat ⇒ invalid_response", async () => {
    const q = await prepared("article L1234-5 du code du travail");
    script = [OLD_SERVER];
    expect(await nav().resolve(q)).toEqual({ ok: false, error: "unsupported" });
    seen.length = 0;
    script = [{ status: 503, body: { error: "not_ready" } }];
    expect(await nav().resolve(q)).toEqual({ ok: false, error: "not_ready" });
    seen.length = 0;
    script = [{ status: 200, body: { matches: "x" } }];
    expect(await nav().resolve(q)).toEqual({ ok: false, error: "invalid_response" });
  });

  it("donnée personnelle restée dans le texte ⇒ refus du pare-feu, rien n'est envoyé", async () => {
    // Contournement du typage : le pare-feu rescanne quand même le corps juste avant l'envoi.
    const res = await nav().resolve("article L1234-5, écrire à jean.dupont@example.com" as PreparedQuery);
    expect(res).toEqual({ ok: false, error: "blocked_by_firewall" });
    expect(seen).toHaveLength(0);
  });

  it("401 : relit le jeton une fois puis réessaie", async () => {
    invalidated = 0;
    script = [{ status: 401, body: { error: "unauthorized" } }, { status: 200, body: RESOLVE_OK }];
    expect((await nav().resolve(await prepared("article L1234-5 du code du travail"))).ok).toBe(true);
    expect(invalidated).toBe(1);
    expect(seen).toHaveLength(2);
  });
});

describe("documents:batchGet", () => {
  it("identifiants de textes normatifs seulement ; rend documents et introuvables", async () => {
    script = [{ status: 200, body: GET_OK }];
    const res = await nav().getDocuments([{ scheme: "legiarti", value: "LEGIARTI000000000000" }]);
    expect(res).toEqual({ ok: true, data: GET_OK });
    expect(seen[0]).toMatchObject({ method: "POST", url: "/v1/documents:batchGet" });
    expect(JSON.parse(seen[0]!.body)).toEqual({ jurisdiction: "FR", ids: [{ scheme: "legiarti", value: "LEGIARTI000000000000" }] });
  });

  it("numéro de pourvoi ou de requête (peut venir du dossier) ⇒ refusé sans envoi ; identifiant mal formé aussi", async () => {
    for (const ids of [
      [{ scheme: "pourvoi", value: "19-12345" }],
      [{ scheme: "requete", value: "2012345" }],
      [{ scheme: "legiarti", value: "Dupont" }],
      [],
    ]) {
      expect(await nav().getDocuments(ids as never), JSON.stringify(ids)).toEqual({ ok: false, error: "invalid_request" });
    }
    expect(seen).toHaveLength(0);
  });

  it("serveur plus ancien ⇒ unsupported", async () => {
    script = [OLD_SERVER];
    expect(await nav().getDocuments([{ scheme: "legiarti", value: L5 }])).toEqual({ ok: false, error: "unsupported" });
  });
});

describe("search:batch", () => {
  it("un corps de recherche par terme préparé, une réponse par requête dans l'ordre", async () => {
    script = [{ status: 200, body: { results: [{ status: 200, response: SEARCH_OK }, { status: 429, error: "rate_limited", retryAfterSec: 30 }] } }];
    const res = await nav().searchBatch([await prepared("faute grave"), await prepared("préavis de démission")], { k: 5 });
    expect(res.ok).toBe(true);
    expect(seen[0]).toMatchObject({ method: "POST", url: "/v1/search:batch" });
    expect(JSON.parse(seen[0]!.body)).toEqual({
      queries: [
        { jurisdiction: "FR", query: "faute grave", k: 5, detail: "d1" },
        { jurisdiction: "FR", query: "préavis de démission", k: 5, detail: "d1" },
      ],
    });
  });

  it("lot vide ou trop grand ⇒ refusé sans envoi ; serveur plus ancien ⇒ unsupported", async () => {
    expect(await nav().searchBatch([])).toEqual({ ok: false, error: "invalid_request" });
    const q = await prepared("faute grave");
    expect(await nav().searchBatch(Array.from({ length: 6 }, () => q))).toEqual({ ok: false, error: "invalid_request" });
    expect(seen).toHaveLength(0);
    script = [OLD_SERVER];
    expect(await nav().searchBatch([q])).toEqual({ ok: false, error: "unsupported" });
  });
});

describe("citations", () => {
  it("GET entrantes avec types et limite ; id d'article seulement", async () => {
    script = [{ status: 200, body: CITATIONS_OK }];
    const res = await nav().citations(`legi:${L5}`, { direction: "in", types: ["vise", "applique"], limit: 10 });
    expect(res).toEqual({ ok: true, data: CITATIONS_OK });
    expect(seen[0]).toMatchObject({ method: "GET", url: `/v1/document/legi%3A${L5}/citations?direction=in&types=vise%2Capplique&limit=10`, body: "" });
  });

  it("id libre (texte du dossier) ⇒ refusé sans envoi", async () => {
    expect(await nav().citations("Dupont_Jean_licencie", { direction: "in" })).toEqual({ ok: false, error: "invalid_request" });
    expect(seen).toHaveLength(0);
  });

  it("document inconnu ⇒ not_found ; serveur plus ancien ⇒ unsupported ; base sans index ⇒ not_ready", async () => {
    script = [{ status: 404, body: { error: "not_found" } }];
    expect(await nav().citations(`legi:${L5}`, { direction: "in" })).toEqual({ ok: false, error: "not_found" });
    script = [OLD_SERVER];
    seen.length = 0;
    expect(await nav().citations(`legi:${L5}`, { direction: "in" })).toEqual({ ok: false, error: "unsupported" });
    script = [{ status: 503, body: { error: "not_ready" } }];
    seen.length = 0;
    expect(await nav().citations(`legi:${L5}`, { direction: "in" })).toEqual({ ok: false, error: "not_ready" });
  });
});

describe("identifiants de décisions et de conventions (relecture)", () => {
  const JUDI = "judilibre:5fca1c5b0a790c1ac7e3a5f1";
  it("citations et lecture acceptent les clés de version des décisions et de KALI ; un texte libre préfixé reste refusé", async () => {
    script = [{ status: 200, body: { ...CITATIONS_OK, id: JUDI, direction: "out" } }];
    expect((await nav().citations(JUDI, { direction: "out" })).ok).toBe(true);
    for (const bad of ["judilibre:Dupont_Jean", "jade:Dupont", "kali:LEGIARTI000006900848x", "dec:cass:19-12345:2020-05-05"]) {
      expect(await nav().citations(bad, { direction: "in" }), bad).toEqual({ ok: false, error: "invalid_request" });
    }
    seen.length = 0;
    script = [{ status: 404, body: { error: "not_found" } }];
    const read = createRemoteDocumentReader({ config: config(), sleep: () => Promise.resolve() });
    for (const id of [JUDI, "jade:CETATEXT000043000000", "constit:CONSTEXT000017667531", "kali:KALIARTI000005789012"]) {
      expect(await read(id), id).toEqual({ ok: false, error: "not_found" });
    }
    expect(seen.map((r) => r.url)).toEqual([JUDI, "jade:CETATEXT000043000000", "constit:CONSTEXT000017667531", "kali:KALIARTI000005789012"].map((i) => `/v1/document/${encodeURIComponent(i)}`));
    expect(await read("judilibre:Dupont_Jean")).toEqual({ ok: false, error: "invalid_request" });
  });

  it("lecteur d'article : corps qui ne finit jamais ⇒ timeout", async () => {
    script = [{ status: 200, stall: true }];
    const read = createRemoteDocumentReader({ config: config(), timeoutMs: 300, sleep: () => Promise.resolve() });
    expect(await read(`legi:${L5}`)).toEqual({ ok: false, error: "timeout" });
  });

  it("corps coupé par le réseau (pas du JSON invalide) ⇒ unreachable, pas « pas encore disponible »", async () => {
    const fetchImpl = (() =>
      Promise.resolve({
        status: 404, ok: false, headers: new Headers(),
        json: () => Promise.reject(new TypeError("terminated")),
        body: null,
      } as unknown as Response)) as typeof fetch;
    const res = await createRemoteNavigation({ config: config(), fetchImpl }).citations(`legi:${L5}`, { direction: "in" });
    expect(res).toEqual({ ok: false, error: "unreachable" });
  });

  it("corps de réponse qui ne finit jamais ⇒ timeout (le délai couvre aussi le corps)", async () => {
    script = [{ status: 200, stall: true }];
    const res = await createRemoteNavigation({ config: config(), timeoutMs: 300 }).citations(`legi:${L5}`, { direction: "in" });
    expect(res).toEqual({ ok: false, error: "timeout" });
  });
});

describe("messages", () => {
  it("unsupported et not_ready : message clair, sans détail technique", () => {
    expect(navigationErrorMessage("unsupported")).toMatch(/pas encore disponible/);
    expect(navigationErrorMessage("not_ready")).toMatch(/pas encore disponible|injoignable/);
    expect(navigationErrorMessage("not_found")).toMatch(/introuvable/);
  });
});
