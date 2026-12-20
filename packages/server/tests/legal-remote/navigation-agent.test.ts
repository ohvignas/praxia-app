// Outils de navigation de l'assistant (plan 02 t2, PR 5) : la préparation des termes a lieu AVANT tout envoi, une
// erreur du serveur devient un message clair, et la sortie ne garde que des champs utiles (citation, titre, texte).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setGlinerDetector } from "@praxia/pii-detector";
import type { RemoteNavigation } from "../../src/legal-remote/navigation";
import { createLegalNavigationTools } from "../../src/legal-remote/navigation-agent";

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

const hit = (id: string, citation: string, notice: string | null = null) => ({
  id, workId: id, citation, title: citation, snippet: `Extrait ${citation}`, url: "https://www.legifrance.gouv.fr/x",
  articleNumber: null, state: "vigueur" as const, notice, matchedBy: ["bm25" as const], officialIds: [],
});

function fakeNav(over: Partial<RemoteNavigation> = {}): RemoteNavigation & { sent: unknown[] } {
  const sent: unknown[] = [];
  return {
    sent,
    resolve: (text) => (sent.push(text), Promise.resolve({ ok: true, data: { baseVersion: "b", matches: [{ id: "legi:LEGIARTI000006900848", citation: "C. trav., art. L1234-5", confidence: "exact", notice: null }] } })),
    getDocuments: (ids) => (sent.push(ids), Promise.resolve({ ok: true, data: { baseVersion: "b", documents: [], notFound: [] } })),
    searchBatch: (qs) => (sent.push(qs), Promise.resolve({ ok: true, data: { results: qs.map((q) => ({ status: 200 as const, response: { baseVersion: "b", semantic: "fts-only" as const, hits: [hit(`id-${q}`, `Réf ${q}`)] } })) } })),
    citations: (id, o) => (sent.push([id, o]), Promise.resolve({ ok: true, data: { baseVersion: "b", id, direction: o.direction, truncated: false, links: [] } })),
    ...over,
  };
}

describe("resoudre_reference", () => {
  it("rend les correspondances (id, citation, confiance)", async () => {
    const nav = fakeNav();
    const out = await createLegalNavigationTools(nav).resolveReference({ reference: "article L1234-5 du code du travail" });
    expect(out).toEqual({ count: 1, results: [{ id: "legi:LEGIARTI000006900848", citation: "C. trav., art. L1234-5", confidence: "exact" }] });
    expect(nav.sent).toEqual(["article L1234-5 du code du travail"]);
  });

  it("nom propre détecté ⇒ rien n'est envoyé (une référence se cite sans nom)", async () => {
    const nav = fakeNav();
    const out = await createLegalNavigationTools(nav).resolveReference({ reference: "article 1240 Maître Jeanne Dupuis" });
    expect(out).toMatchObject({ count: 0, results: [] });
    expect((out as { error?: string }).error).toBeTruthy();
    expect(nav.sent).toEqual([]);
  });

  it("numéro de pourvoi ou de requête dans la référence (peut venir du dossier) ⇒ rien n'est envoyé", async () => {
    const nav = fakeNav();
    for (const reference of ["Cass. soc. 12 mars 2019, n° 17-21.044", "pourvoi 19-12345", "CE, requête n° 412345"]) {
      const out = await createLegalNavigationTools(nav).resolveReference({ reference });
      expect(out, reference).toMatchObject({ count: 0, results: [] });
      expect((out as { error: string }).error).toMatch(/numéro de pourvoi/);
    }
    expect(nav.sent).toEqual([]);
    // Un numéro de loi ou de décret n'est pas un numéro de dossier.
    await createLegalNavigationTools(nav).resolveReference({ reference: "loi n° 2008-596" });
    await createLegalNavigationTools(nav).resolveReference({ reference: "décret n° 2019-1234" });
    // Actes de l'Union européenne : « n° AAAA/NNN » ou « n° NNN/AAAA » ne sont pas des numéros de RG.
    const eu = ["règlement (UE) n° 2016/679", "directive n° 2019/1152", "règlement (CE) n° 593/2008", "règlement (UE) n° 1215/2012"];
    for (const reference of eu) await createLegalNavigationTools(nav).resolveReference({ reference });
    expect(nav.sent).toEqual(["loi n° 2008-596", "décret n° 2019-1234", ...eu]);
  });

  it("autres numéros de dossier (requête CAA/TA, RG, « numéro », espace de milliers) ⇒ rien n'est envoyé", async () => {
    const nav = fakeNav();
    for (const reference of [
      "CAA Paris n° 19PA01234", "CA Paris RG 19/01234", "CE numéro 412345", "CE n° 412 345",
      "CA Aix n° RG: 19/01234", "CA Aix RG 2019/01234", "CA Paris arrêt n° 19/01234",
      "CA Lyon R.G. 19/01234", "CE n°  412345", "CE n° : 412345", "CE numéro de requête 412345", "CE n° 412.345",
    ]) {
      const out = await createLegalNavigationTools(nav).resolveReference({ reference });
      expect((out as { error?: string }).error, reference).toMatch(/numéro de pourvoi/);
    }
    expect(nav.sent).toEqual([]);
  });

  it("un ECLI de cour administrative d'appel (identifiant public) n'est pas pris pour un numéro de requête", async () => {
    const nav = fakeNav();
    const out = await createLegalNavigationTools(nav).resolveReference({ reference: "ECLI:FR:CAAPA:2019:19PA01234.20190312" });
    // (La préparation des termes existante refuse aujourd'hui tout ECLI comme « nom possible » : hors de ce contrôle.)
    expect((out as { error?: string }).error ?? "").not.toMatch(/numéro de pourvoi/);
  });

  it("serveur plus ancien ⇒ message « pas encore disponible », sans détail technique", async () => {
    const nav = fakeNav({ resolve: () => Promise.resolve({ ok: false, error: "unsupported" }) });
    const out = await createLegalNavigationTools(nav).resolveReference({ reference: "article L1234-5 du code du travail" });
    expect(out).toMatchObject({ count: 0, results: [] });
    expect((out as { error: string }).error).toMatch(/pas encore disponible/);
  });
});

describe("chercher_lot_juridique", () => {
  it("chaque terme préparé, envoyés en un lot ; une entrée par terme, dans l'ordre", async () => {
    const nav = fakeNav();
    const out = await createLegalNavigationTools(nav).searchBatch({ queries: ["faute grave", "préavis de démission"], limit: 3 });
    expect(nav.sent).toEqual([["faute grave", "préavis de démission"]]);
    expect(out.results.map((r) => ("count" in r ? r.count : -1))).toEqual([1, 1]);
    expect(out.results[0]).toMatchObject({ query: "faute grave", results: [{ id: "id-faute grave", citation: "Réf faute grave" }] });
  });

  it("terme refusé à la préparation : son entrée porte l'erreur, les autres partent", async () => {
    const nav = fakeNav();
    const out = await createLegalNavigationTools(nav).searchBatch({ queries: ["arrêt Blanco", "faute grave"] });
    expect(nav.sent).toEqual([["faute grave"]]);
    expect(out.results[0]).toMatchObject({ query: "arrêt Blanco" });
    expect((out.results[0] as { error?: string }).error).toBeTruthy();
    expect(out.results[1]).toMatchObject({ query: "faute grave", count: 1 });
  });

  it("terme avec un numéro de pourvoi ⇒ refusé à sa place, les autres partent", async () => {
    const nav = fakeNav();
    const out = await createLegalNavigationTools(nav).searchBatch({ queries: ["Cass. soc. 19-12.345 licenciement", "faute grave"] });
    expect(nav.sent).toEqual([["faute grave"]]);
    expect((out.results[0] as { error?: string }).error).toMatch(/numéro de pourvoi/);
    expect(out.results[1]).toMatchObject({ query: "faute grave", count: 1 });
  });

  it("erreur d'une seule requête du lot (429) ⇒ message sur cette entrée ; lot entier refusé ⇒ message sur chaque entrée", async () => {
    const one = fakeNav({
      searchBatch: () => Promise.resolve({ ok: true, data: { results: [{ status: 429, error: "rate_limited", retryAfterSec: 30 }] } }),
    });
    const a = await createLegalNavigationTools(one).searchBatch({ queries: ["faute grave"] });
    expect((a.results[0] as { error: string }).error).toMatch(/limite/);
    const all = fakeNav({ searchBatch: () => Promise.resolve({ ok: false, error: "unsupported" }) });
    const b = await createLegalNavigationTools(all).searchBatch({ queries: ["faute grave", "préavis"] });
    for (const r of b.results) expect((r as { error: string }).error).toMatch(/pas encore disponible/);
  });
});

describe("lire_documents", () => {
  it("documents lus : citation, titre, texte, mention de période ; introuvables listés", async () => {
    const nav = fakeNav({
      getDocuments: () =>
        Promise.resolve({
          ok: true,
          data: {
            baseVersion: "b",
            documents: [{
              id: "legi:LEGIARTI000006900848", workId: "w", citation: "C. trav., art. L1234-5", title: "Article L1234-5",
              url: "https://www.legifrance.gouv.fr/x", articleNumber: "L1234-5", state: "vigueur", notice: "Version abrogée au 2020-01-01",
              docType: "article", validFrom: "2008-05-01", validTo: null, officialIds: [], zone: "all", text: "Texte entier.", truncated: false,
            }],
            notFound: ["LEGIARTI000000000000"],
          },
        }),
    });
    const out = await createLegalNavigationTools(nav).readDocuments({ ids: [{ scheme: "legiarti", value: "LEGIARTI000006900848" }, { scheme: "legiarti", value: "LEGIARTI000000000000" }] });
    expect(out).toEqual({
      documents: [{
        id: "legi:LEGIARTI000006900848", citation: "C. trav., art. L1234-5", title: "Article L1234-5", url: "https://www.legifrance.gouv.fr/x",
        articleNumber: "L1234-5", validFrom: "2008-05-01", validTo: null, text: "Texte entier.", truncated: false, notice: "Version abrogée au 2020-01-01",
      }],
      notFound: ["LEGIARTI000000000000"],
    });
  });

  it("identifiant refusé (numéro de pourvoi) ⇒ message, rien n'est envoyé", async () => {
    const nav = fakeNav({ getDocuments: () => Promise.resolve({ ok: false, error: "invalid_request" }) });
    const out = await createLegalNavigationTools(nav).readDocuments({ ids: [{ scheme: "pourvoi" as never, value: "19-12345" }] });
    expect(out).toMatchObject({ documents: [], notFound: [] });
    expect((out as { error: string }).error).toMatch(/identifiant/i);
  });
});

describe("citations_article", () => {
  it("décisions qui citent l'article : citation et type ; référence brute gardée à part", async () => {
    const nav = fakeNav({
      citations: (id, o) =>
        Promise.resolve({
          ok: true,
          data: {
            baseVersion: "b", id, direction: o.direction, truncated: true,
            links: [
              { type: "vise", origin: "producer", confidence: 1, target: { id: "judilibre:D1@1", workId: "judilibre:D1", citation: "Cass. soc., 5 mai 2020, n° 19-12345" } },
              { type: "cite", origin: "extraction", confidence: 0.6, target: { raw: "article 9999 du code imaginaire" } },
            ],
          },
        }),
    });
    const out = await createLegalNavigationTools(nav).citations({ id: "legi:LEGIARTI000006900848", direction: "in" });
    expect(out).toEqual({
      direction: "in",
      truncated: true,
      results: [
        { id: "judilibre:D1@1", citation: "Cass. soc., 5 mai 2020, n° 19-12345", type: "vise", origin: "producer" },
        { reference: "article 9999 du code imaginaire", type: "cite", origin: "extraction" },
      ],
    });
  });

  it("base sans index (503) ⇒ message « pas encore disponible »", async () => {
    const nav = fakeNav({ citations: () => Promise.resolve({ ok: false, error: "not_ready" }) });
    const out = await createLegalNavigationTools(nav).citations({ id: "legi:LEGIARTI000006900848", direction: "in" });
    expect(out).toMatchObject({ results: [] });
    expect((out as { error: string }).error).toMatch(/pas encore disponible/);
  });
});
