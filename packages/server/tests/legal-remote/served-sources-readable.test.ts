// Rapport du 17/12 : le serveur juridique sert la justice administrative (`ja:`), le BOFiP (`boi:`), la CNIL (`cnil:`),
// les dossiers législatifs (`dole:`) et les questions écrites (`qe:`), mais l'app ne savait lire par identifiant que
// LEGI, KALI et les décisions publiées. Formes réellement servies (catalogue du 2026.12.04, relevé en lecture seule) :
// `ja:DTA_2507108_20261112`, `ja:DCA_20MA01331_20261106`, `boi:BOI-TVA-DECLA-20-20-30-20230118`, `cnil:CNILTEXT000042096131`,
// `dole:JORFDOLE000055056488`, `qe:an:17:5268`, `qe:senat:7:SEQ850624574`.
//
// Règle gardée : rien d'écrit d'après le dossier ne part dans une URL. Un identifiant officiel à 12 chiffres part
// toujours ; toute autre clé (numéro de requête, segments libres) seulement si le serveur l'a rendue dans ce processus.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setGlinerDetector } from "@praxia/pii-detector";
import { citingDecisionsOnline, readLegalLibraryDocumentOnline } from "../../src/api/v1/praxia/legal-library/online";
import type { PrepareDeps } from "../../src/legal-remote/prepare-query";
import { isClientDocumentId, isSendableDocumentId } from "../../src/legal-remote/read-document";
import { createRemoteLegalSearchService } from "../../src/legal-remote/remote-search";
import { createServedKeys } from "../../src/legal-remote/served-keys";
import { unreadableServerKeyPrefix } from "../../src/legal-remote/server-limits";

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

const SERVED = {
  ta: "ja:DTA_2507108_20261112",
  caa: "ja:DCA_20MA01331_20261106",
  ce: "ja:DCE_493386_20261103",
  boi: "boi:BOI-TVA-DECLA-20-20-30-20230118",
  cnil: "cnil:CNILTEXT000042096131",
  dole: "dole:JORFDOLE000055056488",
  qeAn: "qe:an:17:5268",
  qeSenat: "qe:senat:7:SEQ850624574",
} as const;
const URL_OF = "https://opendata.justice-administrative.fr/x";

describe("formes strictes : identifiants officiels à 12 chiffres", () => {
  it("CNIL, DOLE, JORF (article ou texte) et ACCO partent sans avoir été rendus", () => {
    for (const id of [SERVED.cnil, SERVED.dole, "jorf:JORFARTI000046123456", "jorf:JORFTEXT000000880200", "acco:ACCOTEXT000047123456"]) {
      expect(isClientDocumentId(id), id).toBe(true);
      expect(unreadableServerKeyPrefix(id), id).toBeNull();
    }
  });

  it("forme mal faite d'une source stricte : « invalide », jamais « non rendue »", () => {
    for (const id of ["cnil:CNILTEXT0420", "dole:Dupont", "jorf:JORFTEXT000000880200X"]) {
      expect(isClientDocumentId(id), id).toBe(false);
      expect(unreadableServerKeyPrefix(id), id).toBeNull();
    }
  });

  it("numéro de requête, segments libres, numéro de question : jamais de forme stricte", () => {
    for (const id of [SERVED.ta, SERVED.caa, SERVED.ce, SERVED.boi, SERVED.qeAn, SERVED.qeSenat, "insee:001515333"]) {
      expect(isClientDocumentId(id), id).toBe(false);
      expect(unreadableServerKeyPrefix(id), id).not.toBeNull();
    }
  });
});

describe("clés rendues par le serveur", () => {
  it("une clé rendue part ; la même forme jamais rendue ne part pas", () => {
    const served = createServedKeys();
    served.remember([SERVED.ta, SERVED.boi, SERVED.qeAn]);
    for (const id of [SERVED.ta, SERVED.boi, SERVED.qeAn]) {
      expect(isSendableDocumentId(id, served), id).toBe(true);
      expect(unreadableServerKeyPrefix(id, served), id).toBeNull();
    }
    expect(isSendableDocumentId("ja:DTA_2621601_20261101", served)).toBe(false);
    expect(unreadableServerKeyPrefix("ja:DTA_2621601_20261101", served)).toBe("ja");
  });

  it("une clé rendue hors contrat (espace, point) ne part pas pour autant", () => {
    const served = createServedKeys();
    served.remember(["ja:Dupont Jean", "boi:BOI.TVA"]);
    expect(isSendableDocumentId("ja:Dupont Jean", served)).toBe(false);
    expect(isSendableDocumentId("boi:BOI.TVA", served)).toBe(false);
  });

  it("mémoire bornée : les plus anciennes sortent", () => {
    const served = createServedKeys(2);
    served.remember(["ja:DTA_1_20200101", "ja:DTA_2_20200101", "ja:DTA_3_20200101"]);
    expect(served.has("ja:DTA_1_20200101")).toBe(false);
    expect(served.has("ja:DTA_3_20200101")).toBe(true);
  });
});

/** Faux serveur juridique : recherche, lecture d'un document, citations ; chaque URL demandée est notée. */
function fakeServer(hitIds: readonly string[], links: readonly string[] = []) {
  const urls: string[] = [];
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  const fetchImpl = ((input: string) => {
    const url = new URL(input);
    urls.push(`${url.pathname}${url.search}`);
    if (url.pathname === "/v1/search") {
      return json({
        baseVersion: "2026.12.04",
        semantic: "fts-only",
        hits: hitIds.map((id) => ({
          id, workId: id, citation: `Réf ${id}`, title: `Réf ${id}`, snippet: "Extrait", url: URL_OF,
          articleNumber: null, state: "vigueur", notice: null, matchedBy: ["bm25"], officialIds: [],
        })),
      });
    }
    const citing = /^\/v1\/document\/([^/]+)\/citations$/.exec(url.pathname);
    if (citing) {
      return json({
        baseVersion: "2026.12.04", id: decodeURIComponent(citing[1]!), direction: "in", truncated: false,
        links: links.map((id) => ({ type: "cite", origin: "extraction", confidence: 0.6, target: { id, workId: `dec:${id}`, citation: `Réf ${id}` } })),
      });
    }
    const doc = /^\/v1\/document\/([^/]+)$/.exec(url.pathname);
    if (doc) {
      const id = decodeURIComponent(doc[1]!);
      return json({
        baseVersion: "2026.12.04", id, legifranceId: null, citation: `Réf ${id}`, title: `Réf ${id}`, articleNumber: null,
        versionDate: "2026-11-12", state: "vigueur", notice: null, url: URL_OF, source: { kind: "server-bases", url: URL_OF },
        text: `Texte de ${id}.`, truncated: false,
      });
    }
    return json({ error: "not_found" }, 404);
  }) as unknown as typeof fetch;
  const noDetect = { detect: () => Promise.resolve({ entities: [] }) } as unknown as PrepareDeps;
  const svc = createRemoteLegalSearchService({}, {
    config: { baseUrl: "https://legal.example", host: "legal.example", token: { get: () => Promise.resolve("t".repeat(32)), invalidate: () => undefined } },
    fetchImpl,
    prepare: noDetect,
  });
  if (svc === null) throw new Error("service");
  return { svc, urls };
}

describe("service réel (client HTTP) : tout ce que la recherche rend se lit", () => {
  it("lire_article et le lecteur ouvrent les décisions TA/CAA/CE, le BOFiP et les questions écrites rendus par une recherche", async () => {
    const all = Object.values(SERVED);
    const { svc, urls } = fakeServer(all);
    const found = await svc.searchRaw({ query: "taxe sur la valeur ajoutée", limit: 10 });
    expect(found.ok).toBe(true);
    for (const id of all) {
      const read = await svc.readArticle({ id });
      expect(read, id).toMatchObject({ found: true, id, text: `Texte de ${id}.` });
      expect(svc.isReadable?.(id), id).toBe(true);
      const ui = await readLegalLibraryDocumentOnline({ remote: svc, jurisdictionId: "fr", documentId: id });
      expect(ui, id).toMatchObject({ ok: true, body: { document: { id } } });
    }
    expect(urls.filter((u) => u.startsWith("/v1/document/")).map((u) => decodeURIComponent(u.slice("/v1/document/".length)))).toEqual(
      all.flatMap((id) => [id, id]),
    );
  });

  it("clé `ja:` jamais rendue (numéro de requête écrit de mémoire ou d'après le dossier) : rien ne part", async () => {
    const { svc, urls } = fakeServer([]);
    const read = await svc.readArticle({ id: "ja:DTA_2621601_20261101" });
    expect(read).toMatchObject({ found: false });
    expect((read as { message: string }).message).toMatch(/n'a pas été rendu/);
    const ui = await readLegalLibraryDocumentOnline({ remote: svc, jurisdictionId: "fr", documentId: "ja:DTA_2621601_20261101" });
    expect(ui.ok).toBe(false);
    expect(await svc.readArticle({ id: "ja:Dupont Jean" })).toMatchObject({ found: false });
    expect(urls).toEqual([]);
  });

  it("identifiant officiel à 12 chiffres (CNIL) : se lit sans recherche préalable", async () => {
    const { svc, urls } = fakeServer([]);
    expect(await svc.readArticle({ id: SERVED.cnil })).toMatchObject({ found: true, id: SERVED.cnil });
    expect(urls).toEqual([`/v1/document/${encodeURIComponent(SERVED.cnil)}`]);
  });

  it("décisions qui citent un article : celles du TA rendues par le serveur sont listées et s'ouvrent", async () => {
    const { svc } = fakeServer([], [SERVED.ta]);
    const out = await citingDecisionsOnline({ remote: svc, documentId: "legi:LEGIARTI000006900848" });
    expect(out).toMatchObject({ ok: true, body: { data: [{ id: SERVED.ta }] } });
    expect(await svc.readArticle({ id: SERVED.ta })).toMatchObject({ found: true, id: SERVED.ta });
  });

  it("assistant : une clé rendue par la recherche de l'écran se lit aussi par lire_documents", async () => {
    const { svc } = fakeServer([SERVED.boi]);
    await svc.searchRaw({ query: "taxe sur la valeur ajoutée" });
    const out = await svc.navigation!.citations({ id: SERVED.boi, direction: "in" });
    expect(out.error).toBeUndefined();
  });
});
