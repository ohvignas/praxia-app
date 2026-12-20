// Relecture de la pile #579→#589 : écarts E1 (identifiant servi mais non lisible), E2 (`officialIds` transmis à
// l'agent), E4 (429 « occupé » d'une requête de lot), E5 (borne du serveur nommée), et `full` pour lire_documents.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setGlinerDetector } from "@praxia/pii-detector";
import { searchLegalLibraryOnline } from "../../src/api/v1/praxia/legal-library/online";
import { createRemoteLegalLibrary } from "../../src/legal-remote/client";
import type { LegalApiConfig } from "../../src/legal-remote/config";
import { createRemoteNavigation, type RemoteNavigation } from "../../src/legal-remote/navigation";
import { createLegalNavigationTools } from "../../src/legal-remote/navigation-agent";
import { prepareLegalQuery } from "../../src/legal-remote/prepare-query";
import { createRemoteArticleReader, toLibraryResult, toLibraryResultWithIds, type RemoteLegalSearchService } from "../../src/legal-remote/remote-search";

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

const hit = (over: Record<string, unknown> = {}) => ({
  id: "jorf:JORFTEXT000000880200", workId: "jorf:JORFTEXT000000880200", citation: "Loi n° 75-1334 du 31 décembre 1975",
  title: "Loi relative à la sous-traitance", snippet: "Extrait", url: "https://www.legifrance.gouv.fr/x", articleNumber: null,
  state: "vigueur" as const, notice: null, matchedBy: ["bm25" as const], officialIds: [], ...over,
});

function fakeNav(over: Partial<RemoteNavigation> = {}): RemoteNavigation & { sent: unknown[] } {
  const sent: unknown[] = [];
  return {
    sent,
    resolve: (t) => (sent.push(t), Promise.resolve({ ok: true, data: { baseVersion: "b", matches: [] } })),
    getDocuments: (ids, o) => (sent.push([ids, o]), Promise.resolve({ ok: true, data: { baseVersion: "b", documents: [], notFound: [] } })),
    searchBatch: (qs) => (sent.push(qs), Promise.resolve({ ok: true, data: { results: [] } })),
    citations: (id, o) => (sent.push([id, o]), Promise.resolve({ ok: true, data: { baseVersion: "b", id, direction: o.direction, truncated: false, links: [] } })),
    ...over,
  };
}

describe("E1 — clé servie sans forme stricte, jamais rendue par le serveur", () => {
  it("citations_article : message distinct (ce qui est lisible, quoi faire), rien n'est envoyé", async () => {
    const nav = fakeNav();
    const out = await createLegalNavigationTools(nav).citations({ id: "boi:BOI-TVA-CHAMP-10-10-20120912", direction: "in" });
    expect(out.error).toMatch(/n'a pas été rendu/);
    expect(out.error).toMatch(/lire_documents/);
    expect(out.error).not.toMatch(/invalide/i);
    expect(nav.sent).toEqual([]);
  });

  it("lire_article : même message pour une clé servie non rendue ; une forme quelconque reste « invalide »", async () => {
    const asked: string[] = [];
    const read = createRemoteArticleReader((id) => (asked.push(id), Promise.resolve({ ok: false, error: "invalid_request" })));
    const a = await read({ id: "boi:BOI-TVA-CHAMP-10-10" });
    expect(a).toMatchObject({ found: false });
    expect((a as { message: string }).message).toMatch(/n'a pas été rendu/);
    const b = await read({ id: "n'importe quoi" });
    expect((b as { message: string }).message).toMatch(/invalide/i);
    expect(asked).toEqual(["n'importe quoi"]);
  });

  it("citations_article : une clé JORF (identifiant officiel à 12 chiffres) part désormais", async () => {
    const nav = fakeNav();
    const out = await createLegalNavigationTools(nav).citations({ id: "jorf:JORFTEXT000000880200", direction: "in" });
    expect(out.error).toBeUndefined();
    expect(nav.sent).toEqual([["jorf:JORFTEXT000000880200", { direction: "in" }]]);
  });
});

describe("E2 — identifiants officiels transmis à l'agent", () => {
  it("un résultat de lot porte ses `officialIds` lisibles par lire_documents (schémas publiés seulement)", () => {
    const r = toLibraryResultWithIds(hit({
      officialIds: [{ scheme: "jorftext", value: "JORFTEXT000000880200" }, { scheme: "pourvoi", value: "17-18.026" }, { scheme: "nor", value: "JUSX7500001L" }],
    }));
    expect(r.officialIds).toEqual([{ scheme: "jorftext", value: "JORFTEXT000000880200" }, { scheme: "nor", value: "JUSX7500001L" }]);
    expect(toLibraryResultWithIds(hit()).officialIds).toBeUndefined();
    // chercher_bibliotheque_juridique : forme du pack local inchangée.
    expect(toLibraryResult(hit({ officialIds: [{ scheme: "jorftext", value: "JORFTEXT000000880200" }] }))).not.toHaveProperty("officialIds");
  });

  it("chercher_lot_juridique rend les `officialIds` de chaque résultat", async () => {
    const nav = fakeNav({
      searchBatch: () => Promise.resolve({
        ok: true,
        data: { results: [{ status: 200, response: { baseVersion: "b", semantic: "fts-only", hits: [hit({ officialIds: [{ scheme: "jorftext", value: "JORFTEXT000000880200" }] })] } }] },
      }),
    });
    const out = await createLegalNavigationTools(nav).searchBatch({ queries: ["sous-traitance"] });
    expect(out.results[0]).toMatchObject({ results: [{ officialIds: [{ scheme: "jorftext", value: "JORFTEXT000000880200" }] }] });
  });
});

describe("E4 — requête de lot refusée parce que le serveur est occupé", () => {
  it("429 avec retryAfterSec court ⇒ « occupée » ; 429 long (quota) ⇒ « limite »", async () => {
    const nav = fakeNav({
      searchBatch: () => Promise.resolve({
        ok: true,
        data: { results: [{ status: 429, error: "rate_limited", retryAfterSec: 2 }, { status: 429, error: "rate_limited", retryAfterSec: 40 }] },
      }),
    });
    const out = await createLegalNavigationTools(nav).searchBatch({ queries: ["faute grave", "préavis"] });
    expect((out.results[0] as { error: string }).error).toMatch(/occupée/);
    expect((out.results[1] as { error: string }).error).toMatch(/limite/);
  });
});

describe("E5 — borne du serveur nommée", () => {
  let server: Server;
  let baseUrl = "";
  let reply: { status: number; body: unknown } = { status: 200, body: {} };
  const bodies: string[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      let b = "";
      req.on("data", (c: Buffer) => (b += c.toString()));
      req.on("end", () => {
        bodies.push(b);
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));
  const config = (): LegalApiConfig => ({ baseUrl, host: "127.0.0.1", token: { get: () => Promise.resolve("t".repeat(32)), invalidate: () => undefined } });
  const noDetect = { detect: () => Promise.resolve({ entities: [] }) } as unknown as Parameters<typeof prepareLegalQuery>[1];

  it("recherche : 400 avec `limit` ⇒ l'échec garde la borne", async () => {
    reply = { status: 400, body: { error: "invalid_request", limit: { name: "kMax", max: 5 } } };
    const p = await prepareLegalQuery("faute grave", noDetect);
    if (!p.ok) throw new Error("prepare");
    const res = await createRemoteLegalLibrary({ config: config() }).search(p.query, { k: 8 });
    expect(res).toEqual({ ok: false, error: "invalid_request", limit: { name: "kMax", max: 5 } });
  });

  it("navigation : 400 avec `limit` ⇒ message de l'agent qui dit la borne", async () => {
    reply = { status: 400, body: { error: "invalid_request", limit: { name: "searchBatchKSum", max: 30 } } };
    const nav = createRemoteNavigation({ config: config() });
    const out = await createLegalNavigationTools(nav).searchBatch({ queries: ["faute grave", "préavis"], limit: 10 });
    for (const r of out.results) expect((r as { error: string }).error).toMatch(/30/);
    expect((out.results[0] as { error: string }).error).not.toMatch(/inutilisable/);
  });

  it("lot : la requête qui dépasse kMax dit sa borne", async () => {
    const nav = fakeNav({
      searchBatch: () => Promise.resolve({ ok: true, data: { results: [{ status: 400, error: "invalid_request", limit: { name: "kMax", max: 5 } }] } }),
    });
    const out = await createLegalNavigationTools(nav).searchBatch({ queries: ["faute grave"], limit: 10 });
    expect((out.results[0] as { error: string }).error).toMatch(/5 résultats/);
  });

  it("écran Bibliothèque : la borne est dite à l'avocat", async () => {
    const remote: RemoteLegalSearchService = {
      available: () => Promise.resolve(true),
      search: () => Promise.resolve([]),
      searchRaw: () => Promise.resolve({ ok: false, error: "invalid_request", limit: { name: "queryChars", max: 40 } }),
      readArticle: () => Promise.reject(new Error("non utilisé")),
    };
    const out = await searchLegalLibraryOnline({ remote, jurisdictionId: "fr", query: "faute grave" });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.status).toBe(400);
    expect(out.body.error.message).toMatch(/40 caractères/);
    expect(out.body.error.message).not.toMatch(/raccourcissez-la ou reformulez-la\.$/);
  });
});

describe("lire_documents : texte complet sur demande, borne claire", () => {
  it("full : envoyé au serveur pour 3 identifiants au plus ; au-delà, refus clair sans envoi", async () => {
    const nav = fakeNav();
    const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ scheme: "legiarti" as const, value: `LEGIARTI00000690084${i}` }));
    await createLegalNavigationTools(nav).readDocuments({ ids: ids(3), full: true });
    expect(nav.sent).toEqual([[ids(3), { full: true }]]);
    const out = await createLegalNavigationTools(nav).readDocuments({ ids: ids(4), full: true });
    expect(out.error).toMatch(/3 identifiants au plus/);
    expect(nav.sent).toHaveLength(1);
  });

  it("navigation.getDocuments : `full: true` part dans le corps", async () => {
    const sent: string[] = [];
    const fetchImpl = ((_u: string, init: RequestInit) => {
      sent.push(init.body as string);
      return Promise.resolve(new Response(JSON.stringify({ baseVersion: "b", documents: [], notFound: [] }), { status: 200, headers: { "content-type": "application/json" } }));
    }) as unknown as typeof fetch;
    const nav = createRemoteNavigation({
      config: { baseUrl: "https://legal.example", host: "legal.example", token: { get: () => Promise.resolve("t".repeat(32)), invalidate: () => undefined } },
      fetchImpl,
    });
    await nav.getDocuments([{ scheme: "legiarti", value: "LEGIARTI000006900848" }], { full: true });
    expect(JSON.parse(sent[0]!)).toMatchObject({ full: true });
  });
});
