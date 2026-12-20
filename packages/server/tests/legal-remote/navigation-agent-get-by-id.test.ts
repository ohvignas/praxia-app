// Plan 03 (b) 2/2, outil lire_documents : une décision sans identifiant officiel non ambigu (TA, CAA) se lit par l'`id`
// d'un résultat. Garde : une clé `ja:` porte un numéro de requête, donc elle ne part que si le serveur l'a rendue plus tôt
// (recherche, résolution, lecture, citations) ; une clé d'article ou de décision publiée (`isClientDocumentId`) part
// toujours. Serveur plus ancien (batchGet refuse `{ id }` : 400) : repli `GET /v1/document/:id` pour chaque clé.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setGlinerDetector } from "@praxia/pii-detector";
import { navigationErrorMessage, type RemoteNavigation } from "../../src/legal-remote/navigation";
import { createLegalNavigationTools } from "../../src/legal-remote/navigation-agent";

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

const KEY = "ja:DTA_2621601_20261101";
const URL = "https://opendata.justice-administrative.fr/recherche/shareFile/DTA_2621601_20261101";
const hit = (id: string) => ({
  id, workId: id, citation: `Réf ${id}`, title: `Réf ${id}`, snippet: "Extrait", url: URL,
  articleNumber: null, state: "vigueur" as const, notice: null, matchedBy: ["bm25" as const], officialIds: [],
});
const doc = (id: string, text = "Excès de pouvoir.") => ({
  id, workId: id, citation: `Réf ${id}`, title: `Réf ${id}`, url: URL, articleNumber: null, state: "vigueur" as const, notice: null,
  docType: "decision" as const, validFrom: null, validTo: null, officialIds: [], zone: "all" as const, text, truncated: false,
});
const read = (id: string, text: string) => ({
  baseVersion: "b", id, legifranceId: null, citation: `Réf ${id}`, title: `Réf ${id}`, articleNumber: null, versionDate: "2026-11-01",
  state: "vigueur" as const, notice: null, url: URL, source: { kind: "server-bases", url: URL }, text, truncated: false,
});

function fakeNav(over: Partial<RemoteNavigation> = {}): RemoteNavigation & { sent: unknown[] } {
  const sent: unknown[] = [];
  return {
    sent,
    resolve: () => Promise.resolve({ ok: true, data: { baseVersion: "b", matches: [] } }),
    getDocuments: (ids) => (sent.push(["get", ids]), Promise.resolve({ ok: true, data: { baseVersion: "b", documents: ids.map((i) => doc("id" in i ? i.id : i.value)), notFound: [] } })),
    searchBatch: (qs) => Promise.resolve({ ok: true, data: { results: qs.map(() => ({ status: 200 as const, response: { baseVersion: "b", semantic: "fts-only" as const, hits: [hit(KEY)] } })) } }),
    citations: (id, o) => Promise.resolve({ ok: true, data: { baseVersion: "b", id, direction: o.direction, truncated: false, links: [] } }),
    ...over,
  };
}

describe("lire_documents par clé", () => {
  it("clé `ja:` jamais rendue par le serveur ⇒ refusée, rien n'est envoyé", async () => {
    const nav = fakeNav();
    const out = await createLegalNavigationTools(nav).readDocuments({ ids: [{ id: KEY }] });
    expect(out).toMatchObject({ documents: [], notFound: [] });
    expect((out as { error: string }).error).toMatch(/id/);
    expect(nav.sent).toEqual([]);
  });

  it("clé rendue par une recherche ⇒ part telle quelle", async () => {
    const nav = fakeNav();
    const tools = createLegalNavigationTools(nav);
    await tools.searchBatch({ queries: ["excès de pouvoir"] });
    const out = await tools.readDocuments({ ids: [{ id: KEY }] });
    expect(nav.sent).toEqual([["get", [{ id: KEY }]]]);
    expect(out.documents.map((d) => d.id)).toEqual([KEY]);
  });

  it("clé d'article ou de décision publiée (forme stricte) ⇒ part sans avoir été rendue", async () => {
    const nav = fakeNav();
    await createLegalNavigationTools(nav).readDocuments({ ids: [{ id: "legi:LEGIARTI000006900848" }, { id: "juri:JURITEXT000046483455" }] });
    expect(nav.sent).toEqual([["get", [{ id: "legi:LEGIARTI000006900848" }, { id: "juri:JURITEXT000046483455" }]]]);
  });
});

describe("lire_documents par clé, serveur plus ancien", () => {
  it("batchGet refuse `{ id }` (400) ⇒ identifiants officiels par batchGet, clés par GET /v1/document/:id ; extrait de 2 000 caractères", async () => {
    const calls: unknown[] = [];
    const nav = fakeNav({
      getDocuments: (ids) => {
        calls.push(["get", ids]);
        return Promise.resolve(ids.some((i) => "id" in i)
          ? { ok: false as const, error: "invalid_request" as const }
          : { ok: true as const, data: { baseVersion: "b", documents: [doc("legi:LEGIARTI000006900848", "Article.")], notFound: [] } });
      },
      readDocument: (id) => (calls.push(["read", id]), Promise.resolve(id === KEY ? { ok: true as const, data: read(KEY, "x".repeat(2500)) } : { ok: false as const, error: "not_found" as const })),
    });
    const tools = createLegalNavigationTools(nav);
    await tools.searchBatch({ queries: ["excès de pouvoir"] });
    const out = await tools.readDocuments({ ids: [{ scheme: "legiarti", value: "LEGIARTI000006900848" }, { id: KEY }, { id: "juri:JURITEXT000046483455" }] });
    expect(calls).toEqual([
      ["get", [{ scheme: "legiarti", value: "LEGIARTI000006900848" }, { id: KEY }, { id: "juri:JURITEXT000046483455" }]],
      ["get", [{ scheme: "legiarti", value: "LEGIARTI000006900848" }]],
      ["read", KEY],
      ["read", "juri:JURITEXT000046483455"],
    ]);
    expect(out.error).toBeUndefined();
    expect(out.documents.map((d) => [d.id, d.text.length, d.truncated, d.validFrom])).toEqual([
      ["legi:LEGIARTI000006900848", 8, false, null],
      [KEY, 2000, true, "2026-11-01"],
    ]);
    expect(out.notFound).toEqual(["juri:JURITEXT000046483455"]);
  });

  it("`full` : le texte servi par GET, entier", async () => {
    const nav = fakeNav({
      getDocuments: () => Promise.resolve({ ok: false as const, error: "invalid_request" as const }),
      readDocument: (id) => Promise.resolve({ ok: true as const, data: read(id, "y".repeat(2500)) }),
    });
    const out = await createLegalNavigationTools(nav).readDocuments({ ids: [{ id: "legi:LEGIARTI000006900848" }], full: true });
    expect(out.documents.map((d) => [d.text.length, d.truncated])).toEqual([[2500, false]]);
  });
});

describe("lire_documents par clé, repli : relecture", () => {
  const legacyNav = (calls: unknown[]) =>
    fakeNav({
      getDocuments: (ids) => {
        calls.push(["get", ids]);
        return Promise.resolve(ids.some((i) => "id" in i)
          ? { ok: false as const, error: "invalid_request" as const }
          : { ok: true as const, data: { baseVersion: "b", documents: [doc("legi:LEGIARTI000006900848", "Article.")], notFound: [] } });
      },
      readDocument: (id) => (calls.push(["read", id]), Promise.resolve(
        id === "legi:LEGIARTI000006900848" ? { ok: true as const, data: read(id, "Article.") }
          : id === KEY ? { ok: true as const, data: read(KEY, "Décision.") }
            : { ok: false as const, error: "invalid_request" as const })),
    });

  it("ancien serveur détecté une fois : l'appel suivant ne retente pas batchGet avec les clés", async () => {
    const calls: unknown[] = [];
    const tools = createLegalNavigationTools(legacyNav(calls));
    await tools.readDocuments({ ids: [{ id: "legi:LEGIARTI000006900848" }] });
    calls.length = 0;
    await tools.readDocuments({ ids: [{ id: "legi:LEGIARTI000006900848" }] });
    expect(calls).toEqual([["read", "legi:LEGIARTI000006900848"]]);
  });

  it("nouvelle baseVersion vue après la détection : batchGet avec les clés est retenté", async () => {
    const calls: unknown[] = [];
    const base = legacyNav(calls);
    const tools = createLegalNavigationTools({
      ...base,
      searchBatch: (qs) => Promise.resolve({ ok: true, data: { results: qs.map(() => ({ status: 200 as const, response: { baseVersion: "b2", semantic: "fts-only" as const, hits: [] } })) } }),
    });
    await tools.readDocuments({ ids: [{ id: "legi:LEGIARTI000006900848" }] });
    await tools.searchBatch({ queries: ["excès de pouvoir"] });
    calls.length = 0;
    await tools.readDocuments({ ids: [{ id: "legi:LEGIARTI000006900848" }] });
    expect(calls[0]).toEqual(["get", [{ id: "legi:LEGIARTI000006900848" }]]);
  });

  it("même document par identifiant et par clé, clé répétée : rendu une fois, sans doublon dans notFound", async () => {
    const calls: unknown[] = [];
    const tools = createLegalNavigationTools(legacyNav(calls));
    await tools.searchBatch({ queries: ["excès de pouvoir"] });
    const out = await tools.readDocuments({
      ids: [{ scheme: "legiarti", value: "LEGIARTI000006900848" }, { id: "legi:LEGIARTI000006900848" }, { id: KEY }, { id: KEY }],
    });
    expect(out.documents.map((d) => d.id)).toEqual(["legi:LEGIARTI000006900848", KEY]);
    expect(out.notFound).toEqual([]);
    expect(calls.filter((c) => (c as unknown[])[0] === "read")).toEqual([["read", "legi:LEGIARTI000006900848"], ["read", KEY]]);
  });

  it("clé que l'ancien serveur refuse par GET (forme hors `DocumentIdV1`) : notFound, les autres documents gardés", async () => {
    const odd = "legi:LEGITEXT000006072050/L1234-5";
    const nav2 = legacyNav([]);
    const t2 = createLegalNavigationTools({ ...nav2, resolve: () => Promise.resolve({ ok: true, data: { baseVersion: "b", matches: [{ id: odd, citation: "C. trav.", confidence: "exact", notice: null }] } }) });
    await t2.resolveReference({ reference: "article L1234-5 du code du travail" });
    const out = await t2.readDocuments({ ids: [{ id: "legi:LEGIARTI000006900848" }, { id: odd }] });
    expect(out.error).toBeUndefined();
    expect(out.documents.map((d) => d.id)).toEqual(["legi:LEGIARTI000006900848"]);
    expect(out.notFound).toEqual([odd]);
  });

  it("clé hors contrat (texte) rendue par erreur : refusée localement, jamais de repli", async () => {
    const calls: unknown[] = [];
    const nav = legacyNav(calls);
    const t = createLegalNavigationTools({ ...nav, resolve: () => Promise.resolve({ ok: true, data: { baseVersion: "b", matches: [{ id: "ja:Dupont Jean", citation: "x", confidence: "exact", notice: null }] } }) });
    await t.resolveReference({ reference: "article L1234-5 du code du travail" });
    const out = await t.readDocuments({ ids: [{ id: "ja:Dupont Jean" }] });
    expect(out.error).toMatch(/Identifiant refusé/);
    expect(calls).toEqual([]);
  });
});

it("numéro de pourvoi mêlé à une clé : refusé localement, sans repli ni envoi", async () => {
  const calls: unknown[] = [];
  const nav = fakeNav({
    getDocuments: (ids) => (calls.push(["get", ids]), Promise.resolve({ ok: false as const, error: "invalid_request" as const })),
    readDocument: (id) => (calls.push(["read", id]), Promise.resolve({ ok: false as const, error: "not_found" as const })),
  });
  const out = await createLegalNavigationTools(nav).readDocuments({ ids: [{ scheme: "pourvoi" as never, value: "19-12345" }, { id: "legi:LEGIARTI000006900848" }] });
  expect(out.error).toMatch(/Identifiant refusé/);
  expect(calls).toEqual([]);
});

it("400 du serveur que la lecture des seuls identifiants officiels reproduit : erreur, ancien serveur non retenu", async () => {
  const calls: unknown[] = [];
  const nav = fakeNav({
    getDocuments: (ids) => (calls.push(["get", ids]), Promise.resolve({ ok: false as const, error: "invalid_request" as const })),
    readDocument: (id) => (calls.push(["read", id]), Promise.resolve({ ok: true as const, data: read(id, "Article.") })),
  });
  const tools = createLegalNavigationTools(nav);
  const ids = [{ scheme: "legiarti" as const, value: "LEGIARTI000006900848" }, { id: "legi:LEGIARTI000006900849" }];
  const out = await tools.readDocuments({ ids });
  expect(out.error).toMatch(/Identifiant refusé/);
  calls.length = 0;
  await tools.readDocuments({ ids });
  expect(calls[0]).toEqual(["get", ids]);
});

it("repli : quota dépassé en cours de lecture ⇒ documents déjà lus rendus avec l'erreur, le reste « non lu », jamais notFound", async () => {
  const calls: unknown[] = [];
  const nav = fakeNav({
    getDocuments: (ids) => {
      calls.push(["get", ids]);
      return Promise.resolve(ids.some((i) => "id" in i)
        ? { ok: false as const, error: "invalid_request" as const }
        : { ok: true as const, data: { baseVersion: "b", documents: [doc("legi:LEGIARTI000006900848", "Article.")], notFound: [] } });
    },
    readDocument: (id) => (calls.push(["read", id]), Promise.resolve(
      id === "legi:LEGIARTI000006900849" ? { ok: true as const, data: read(id, "Article 849.") }
        : id === "juri:JURITEXT000046483455" ? { ok: false as const, error: "rate_limited" as const }
          : { ok: false as const, error: "not_found" as const })),
  });
  const out = await createLegalNavigationTools(nav).readDocuments({
    ids: [
      { scheme: "legiarti", value: "LEGIARTI000006900848" },
      { id: "legi:LEGIARTI000006900849" },
      { id: "juri:JURITEXT000046483455" },
      { id: "legi:LEGIARTI000006900850" },
    ],
  });
  expect(out.documents.map((d) => d.id)).toEqual(["legi:LEGIARTI000006900848", "legi:LEGIARTI000006900849"]);
  expect(out.notFound).toEqual([]);
  expect(out.unread).toEqual(["juri:JURITEXT000046483455", "legi:LEGIARTI000006900850"]);
  expect(out.error).toBe(navigationErrorMessage("rate_limited"));
  // Rien n'est demandé après le refus du quota.
  expect(calls.filter((c) => (c as unknown[])[0] === "read")).toEqual([["read", "legi:LEGIARTI000006900849"], ["read", "juri:JURITEXT000046483455"]]);
});

it("repli : identifiant ambigu ⇒ consigne dans `ambiguous`, ni introuvable ni perdu, les clés lues par GET", async () => {
  const ECLI = "ECLI:FR:CCASS:2020:SO00001";
  const nav = fakeNav({
    getDocuments: (ids) => Promise.resolve(ids.some((i) => "id" in i)
      ? { ok: false as const, error: "invalid_request" as const }
      : { ok: true as const, data: { baseVersion: "b", documents: [], notFound: [ECLI], ambiguous: [{ scheme: "ecli" as const, value: ECLI, candidates: 2 }] } }),
    readDocument: (id) => Promise.resolve({ ok: true as const, data: read(id, "Article.") }),
  });
  const out = await createLegalNavigationTools(nav).readDocuments({ ids: [{ scheme: "ecli", value: ECLI }, { id: "legi:LEGIARTI000006900849" }] });
  expect(out.error).toBeUndefined();
  expect(out.documents.map((d) => d.id)).toEqual(["legi:LEGIARTI000006900849"]);
  expect(out.notFound).toEqual([]);
  expect(out.ambiguous).toEqual([{ identifiant: ECLI, message: "2 décisions portent cet identifiant : passe par resoudre_reference puis lis par { id }" }]);
});
