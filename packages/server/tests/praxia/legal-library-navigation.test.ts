// Écran Bibliothèque, navigation (plan 02 t2, PR 5) : la référence exacte reconnue par le serveur est signalée, la
// mention de période reste à part de l'extrait, et « Décisions qui citent cet article » se dégrade proprement.
import { describe, expect, it } from "vitest";
import type { RemoteNavigation } from "../../src/legal-remote/navigation";
import type { RemoteLegalSearchService } from "../../src/legal-remote/remote-search";
import { citingDecisionsOnline, searchLegalLibraryOnline } from "../../src/api/v1/praxia/legal-library/online";

const service = (over: Partial<RemoteLegalSearchService>): RemoteLegalSearchService => ({
  available: () => Promise.resolve(true),
  search: () => Promise.resolve([]),
  searchRaw: () => Promise.reject(new Error("inutile")),
  readArticle: () => Promise.reject(new Error("inutile")),
  ...over,
});

describe("recherche : référence exacte et mention de période", () => {
  it("référence seule reconnue (matchedBy citation) ⇒ exactReference ; mention de période hors de l'extrait", async () => {
    const remote = service({
      searchRaw: () =>
        Promise.resolve({
          ok: true as const, baseVersion: "v", sentQuery: "q", removedCount: 0,
          results: [{ id: "legi:LEGIARTI000006900848", citation: "C. trav., art. L1234-5", title: "Article L1234-5", snippet: "Extrait — Version abrogée" }],
          details: [{ snippet: "Extrait", notice: "Version abrogée", matchedBy: ["citation"] }],
        }),
    });
    const res = await searchLegalLibraryOnline({ remote, jurisdictionId: "FR", query: "L1234-5" });
    if (!res.ok) throw new Error("échec");
    expect(res.body.data[0]).toMatchObject({ text: "Extrait", notice: "Version abrogée", exactReference: true });
  });

  it("résultat plein texte ordinaire : ni exactReference ni notice", async () => {
    const remote = service({
      searchRaw: () =>
        Promise.resolve({
          ok: true as const, baseVersion: "v", sentQuery: "q", removedCount: 0,
          results: [{ id: "X", citation: "c", title: "t", snippet: "s" }],
          details: [{ snippet: "s", notice: null, matchedBy: ["bm25", "citation"] }],
        }),
    });
    const res = await searchLegalLibraryOnline({ remote, jurisdictionId: "FR", query: "q" });
    if (!res.ok) throw new Error("échec");
    expect(res.body.data[0]).not.toHaveProperty("exactReference");
    expect(res.body.data[0]).not.toHaveProperty("notice");
  });
});

const L5 = "legi:LEGIARTI000006900848";
const citations = (r: Awaited<ReturnType<RemoteNavigation["citations"]>>): RemoteNavigation["citations"] => () => Promise.resolve(r);

describe("décisions qui citent cet article", () => {
  it("décisions seulement (les articles et références brutes sont écartés), dans l'ordre du serveur", async () => {
    const remote = service({
      citations: citations({
        ok: true,
        data: {
          baseVersion: "v", id: L5, direction: "in", truncated: true,
          links: [
            { type: "vise", origin: "producer", confidence: 1, target: { id: "judilibre:5fca1c5b0a790c1ac7e3a5f1", workId: "ecli:ECLI:FR:CCASS:2020:SO00001", citation: "Cass. soc., 5 mai 2020" } },
            { type: "cite", origin: "extraction", confidence: 0.6, target: { id: "legi:LEGIARTI000006900847", workId: "legi:LEGITEXT000006072050/L1234-1", citation: "C. trav., art. L1234-1" } },
            { type: "applique", origin: "extraction", confidence: 0.5, target: { id: "jade:CETATEXT000043000000", workId: "jade:CETATEXT000043000000", citation: "CE, 3 mars 2021" } },
            { type: "cite", origin: "extraction", confidence: 0.5, target: { raw: "article L1234-5" } },
          ],
        },
      }),
    });
    const res = await citingDecisionsOnline({ remote, documentId: L5 });
    expect(res).toEqual({
      ok: true,
      status: 200,
      body: { data: [{ id: "judilibre:5fca1c5b0a790c1ac7e3a5f1", citation: "Cass. soc., 5 mai 2020" }, { id: "jade:CETATEXT000043000000", citation: "CE, 3 mars 2021" }], truncated: true },
    });
  });

  it("décision sans ECLI (clé « dec: ») gardée ; liste coupée sans décision ⇒ vide mais truncated", async () => {
    const withDec = service({
      citations: citations({
        ok: true,
        data: { baseVersion: "v", id: L5, direction: "in", truncated: false, links: [{ type: "vise", origin: "producer", confidence: 1, target: { id: "judilibre:5fca1c5b0a790c1ac7e3a5f1", workId: "dec:cass:19-12345:2020-05-05", citation: "Cass. soc., 5 mai 2020" } }] },
      }),
    });
    expect(await citingDecisionsOnline({ remote: withDec, documentId: L5 })).toMatchObject({ body: { data: [{ citation: "Cass. soc., 5 mai 2020" }] } });
    const onlyArticles = service({
      citations: citations({
        ok: true,
        data: { baseVersion: "v", id: L5, direction: "in", truncated: true, links: [{ type: "cite", origin: "extraction", confidence: 0.5, target: { id: "legi:LEGIARTI000006900847", workId: "legi:X/L1", citation: "C. trav., art. L1234-1" } }] },
      }),
    });
    expect(await citingDecisionsOnline({ remote: onlyArticles, documentId: L5 })).toMatchObject({ body: { data: [], truncated: true } });
  });

  it("décision que le lecteur ne peut pas ouvrir (clé celex:, ja:) ⇒ pas listée", async () => {
    const svc = service({
      citations: citations({
        ok: true,
        data: { baseVersion: "v", id: L5, direction: "in", truncated: false, links: [
          { type: "cite", origin: "extraction", confidence: 0.6, target: { id: "celex:62019CJ0001", workId: "ecli:ECLI:EU:C:2020:1", citation: "CJUE, 1er janv. 2020" } },
          { type: "cite", origin: "extraction", confidence: 0.6, target: { id: "ja:DTA_1901234_20200101", workId: "dec:ta:1901234:2020-01-01", citation: "TA Paris, 1er janv. 2020" } },
        ] },
      }),
    });
    expect(await citingDecisionsOnline({ remote: svc, documentId: L5 })).toMatchObject({ body: { data: [] } });
  });

  it("serveur plus ancien ou base sans index ⇒ 503 « pas encore disponible » ; document inconnu ⇒ 404 ; id invalide ⇒ 400", async () => {
    for (const error of ["unsupported", "not_ready"] as const) {
      const res = await citingDecisionsOnline({ remote: service({ citations: citations({ ok: false, error }) }), documentId: L5 });
      expect(res).toMatchObject({ ok: false, status: 503, body: { error: { type: "citations_not_available_yet" } } });
      expect(JSON.stringify(res)).toContain("pas encore disponible");
    }
    expect(await citingDecisionsOnline({ remote: service({ citations: citations({ ok: false, error: "not_found" }) }), documentId: L5 })).toMatchObject({ status: 404 });
    expect(await citingDecisionsOnline({ remote: service({ citations: citations({ ok: false, error: "invalid_request" }) }), documentId: "x" })).toMatchObject({ status: 400 });
  });

  it("service sans navigation (ancienne construction) ⇒ 503 « pas encore disponible »", async () => {
    expect(await citingDecisionsOnline({ remote: service({}), documentId: L5 })).toMatchObject({ status: 503 });
  });
});
