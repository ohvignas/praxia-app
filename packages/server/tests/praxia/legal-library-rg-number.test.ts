// Écran Bibliothèque : un numéro de répertoire général (RG) identifie l'affaire d'un client et n'est l'identifiant
// d'aucune décision publiée. Il est refusé explicitement, avec un message clair, avant tout envoi. Un numéro de
// pourvoi ou de requête tapé par l'avocat continue de partir (identifiant d'une décision publiée).
import { describe, expect, it } from "vitest";
import { searchLegalLibraryOnline } from "../../src/api/v1/praxia/legal-library/online";
import type { RemoteLegalSearchService } from "../../src/legal-remote/remote-search";

function fakeRemote(): RemoteLegalSearchService & { sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    available: () => Promise.resolve(true),
    search: () => Promise.resolve([]),
    searchRaw: (input) => (sent.push(input.query), Promise.resolve({ ok: true, results: [] } as never)),
    readArticle: () => Promise.reject(new Error("non utilisé")),
  };
}

describe("Bibliothèque : numéro de RG", () => {
  it("RG sous ses formes usuelles ⇒ 400, message clair, rien n'est envoyé", async () => {
    const remote = fakeRemote();
    for (const query of ["CA Aix RG 19/01234", "RG 19/01234", "R.G. : 2019/01234", "CA Paris n° 19/01234", "licenciement RG n° 19/01234", "RG １９/０１２３４"]) {
      const out = await searchLegalLibraryOnline({ remote, jurisdictionId: "fr", query });
      expect(out.ok, query).toBe(false);
      if (out.ok) continue;
      expect(out.status, query).toBe(400);
      expect(out.body.error.message, query).toMatch(/répertoire général \(RG\)/);
      expect(out.body.error.message, query).toMatch(/affaire d'un client/);
      expect(out.body.error.message, query).not.toMatch(/nom ou une donnée personnelle/);
    }
    expect(remote.sent).toEqual([]);
  });

  it("pourvoi, requête et actes de l'Union tapés par l'avocat : toujours envoyés", async () => {
    const remote = fakeRemote();
    const queries = ["pourvoi n° 17-18.026", "CE n° 412345", "règlement (UE) n° 2016/679", "faute grave"];
    for (const query of queries) await searchLegalLibraryOnline({ remote, jurisdictionId: "fr", query });
    expect(remote.sent).toEqual(queries);
  });
});
