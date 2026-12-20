// #603 I2 : un identifiant qui désigne plusieurs œuvres ne se lit plus « introuvable ». Le client demande le motif au
// serveur (`x-praxia-get-reasons: ambiguous`, sur `documents:batchGet` seulement) et l'outil lire_documents le transforme
// en consigne : passer par resoudre_reference, puis lire par `{ id }`.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setGlinerDetector } from "@praxia/pii-detector";
import type { LegalApiConfig } from "../../src/legal-remote/config";
import { createRemoteNavigation, type RemoteNavigation } from "../../src/legal-remote/navigation";
import { createLegalNavigationTools } from "../../src/legal-remote/navigation-agent";

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

const ECLI = "ECLI:FR:TAPAR:2019:1901234.20190312";
const config: LegalApiConfig = {
  baseUrl: "https://legal-api.test",
  host: "legal-api.test",
  token: { get: () => Promise.resolve("pla1.test.fake-token-value.sig"), invalidate: () => undefined },
};

describe("client : motif `ambiguous` demandé au serveur", () => {
  it("batchGet envoie `x-praxia-get-reasons: ambiguous` et rend le motif", async () => {
    const sent: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchImpl = ((url: string, init: RequestInit) => {
      sent.push({ url, headers: init.headers as Record<string, string> });
      const body = { baseVersion: "b1", documents: [], notFound: [ECLI], ambiguous: [{ scheme: "ecli", value: ECLI, candidates: 2 }] };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
    }) as typeof fetch;
    const res = await createRemoteNavigation({ config, fetchImpl }).getDocuments([{ scheme: "ecli", value: ECLI }]);
    expect(sent.map((s) => [s.url, s.headers["x-praxia-get-reasons"]])).toEqual([["https://legal-api.test/v1/documents:batchGet", "ambiguous"]]);
    expect(res).toEqual({ ok: true, data: { baseVersion: "b1", documents: [], notFound: [ECLI], ambiguous: [{ scheme: "ecli", value: ECLI, candidates: 2 }] } });
  });

  it("les autres routes n'envoient pas l'en-tête", async () => {
    const sent: Array<Record<string, string>> = [];
    const fetchImpl = ((_url: string, init: RequestInit) => {
      sent.push(init.headers as Record<string, string>);
      return Promise.resolve(new Response(JSON.stringify({ baseVersion: "b1", matches: [] }), { status: 200 }));
    }) as typeof fetch;
    await createRemoteNavigation({ config, fetchImpl }).resolve("article L1234-5 du code du travail" as never);
    expect(sent.map((h) => h["x-praxia-get-reasons"])).toEqual([undefined]);
  });
});

const nav = (over: Partial<RemoteNavigation>): RemoteNavigation => ({
  resolve: () => Promise.resolve({ ok: true, data: { baseVersion: "b", matches: [] } }),
  getDocuments: () => Promise.resolve({ ok: true, data: { baseVersion: "b", documents: [], notFound: [] } }),
  searchBatch: () => Promise.resolve({ ok: true, data: { results: [] } }),
  citations: (id, o) => Promise.resolve({ ok: true, data: { baseVersion: "b", id, direction: o.direction, truncated: false, links: [] } }),
  ...over,
});

describe("lire_documents : identifiant ambigu", () => {
  it("motif `ambiguous` ⇒ consigne claire, plus dans notFound", async () => {
    const tools = createLegalNavigationTools(nav({
      getDocuments: () => Promise.resolve({
        ok: true,
        data: { baseVersion: "b", documents: [], notFound: [ECLI, "LEGIARTI000000000001"], ambiguous: [{ scheme: "ecli", value: ECLI, candidates: 2 }] },
      }),
    }));
    const out = await tools.readDocuments({ ids: [{ scheme: "ecli", value: ECLI }, { scheme: "legiarti", value: "LEGIARTI000000000001" }] });
    expect(out.notFound).toEqual(["LEGIARTI000000000001"]);
    expect(out.ambiguous).toEqual([
      { identifiant: ECLI, message: "2 décisions portent cet identifiant : passe par resoudre_reference puis lis par { id }" },
    ]);
  });

  it("sans motif (serveur plus ancien) : notFound inchangé, pas de champ `ambiguous`", async () => {
    const tools = createLegalNavigationTools(nav({
      getDocuments: () => Promise.resolve({ ok: true, data: { baseVersion: "b", documents: [], notFound: [ECLI] } }),
    }));
    const out = await tools.readDocuments({ ids: [{ scheme: "ecli", value: ECLI }] });
    expect(out).toEqual({ documents: [], notFound: [ECLI] });
  });
});
