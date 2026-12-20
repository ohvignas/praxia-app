/**
 * Assistant : quand la règle de pseudonymisation retire un nom de la requête, le modèle le sait ; et une requête
 * réduite à un mot vide de sens (« arrêt », « loi ») n'est pas envoyée. Aucun nom n'est jamais envoyé.
 * Sorties de `prepareLegalQuery` constatées le 20/11/2026 sur les sept exemples (détecteur local simulé « rien trouvé »).
 */
import { describe, expect, it, vi } from "vitest";
import { buildAgentTools } from "../../src/api/v1/praxia/agent/tools";
import { remoteLegalErrorMessage, type RemoteLegalLibrary } from "../../src/legal-remote/client";
import { prepareLegalQuery } from "../../src/legal-remote/prepare-query";
import { LegalLibraryUnavailableError, createRemoteLegalSearch, isMeaninglessQuery } from "../../src/legal-remote/remote-search";

const deps = { detect: () => Promise.resolve({ entities: [] }), detectorStatus: () => ({ state: "ready" }) } as never;

function library() {
  const search = vi.fn((_q: string) => Promise.resolve({ ok: true as const, coldStart: false, data: { baseVersion: "2026.11.20", semantic: "fts-only" as const, hits: [] } }));
  return { search, lib: { host: "legal-api.praxia.illith.com", search } as unknown as RemoteLegalLibrary };
}

describe("ce que la règle fait des sept exemples (constat, inchangé par cette PR)", () => {
  it("names are removed, never sent; one example is refused outright", async () => {
    const out: Record<string, string> = {};
    for (const q of ["arrêt Blanco", "jurisprudence Perruche", "loi Badinter", "arrêt Société Tropic", "arrêt Société Tropic Travaux Signalisation", "Cass. soc. Renault", "arrêt Perruche"]) {
      const r = await prepareLegalQuery(q, deps);
      out[q] = r.ok ? `envoyable: ${r.query}` : `refusé: ${r.reason}`;
    }
    expect(out).toEqual({
      "arrêt Blanco": "envoyable: arrêt",
      "jurisprudence Perruche": "envoyable: jurisprudence",
      "loi Badinter": "envoyable: loi",
      "arrêt Société Tropic": "envoyable: arrêt Société",
      "arrêt Société Tropic Travaux Signalisation": "envoyable: arrêt Société",
      // Incohérence connue, non tranchée ici : cet exemple est refusé alors que les autres sont tronqués.
      "Cass. soc. Renault": "refusé: possible_name",
      "arrêt Perruche": "envoyable: arrêt",
    });
  });
});

describe("assistant : requête réduite à un mot vide", () => {
  it("none of the seven examples reaches the server; six are refused as « name only », one as a possible name", async () => {
    const NAME_ONLY = remoteLegalErrorMessage("name_only");
    const expected: Record<string, string> = {
      "arrêt Blanco": NAME_ONLY,
      "jurisprudence Perruche": NAME_ONLY,
      "loi Badinter": NAME_ONLY,
      "arrêt Société Tropic": NAME_ONLY,
      "arrêt Société Tropic Travaux Signalisation": NAME_ONLY,
      "arrêt Perruche": NAME_ONLY,
      // Refus antérieur à cette PR, par une autre règle (mot à majuscule en tête de phrase).
      "Cass. soc. Renault": remoteLegalErrorMessage("possible_name"),
    };
    for (const [q, message] of Object.entries(expected)) {
      const { search, lib } = library();
      const failure = await createRemoteLegalSearch(lib, deps)({ query: q }).catch((e: unknown) => e);
      expect(search, q).not.toHaveBeenCalled();
      expect(failure, q).toBeInstanceOf(LegalLibraryUnavailableError);
      expect((failure as Error).message, q).toBe(message);
    }
    expect(NAME_ONLY).toContain("la recherche par nom");
    expect(NAME_ONLY).toContain("Ne cite aucun article, arrêt ou chiffre de mémoire comme s'il venait de cette recherche");
  });

  it("isMeaninglessQuery: empty words only, whatever the punctuation; a legal notion is meaningful", () => {
    for (const q of ["arrêt", "loi", "jurisprudence", "arrêt Société", "Arrêt de la Cour", "", "  ", "l'arrêt"]) expect(isMeaninglessQuery(q), q).toBe(true);
    for (const q of ["préavis", "arrêt responsabilité", "loi de 1985 accidents de la circulation", "L. 1237-1", "1240"]) expect(isMeaninglessQuery(q), q).toBe(false);
  });

  it("a query typed without any name is always sent as it is, even a single generic word", async () => {
    const { search, lib } = library();
    const results = await createRemoteLegalSearch(lib, deps)({ query: "jurisprudence" });
    expect(search).toHaveBeenCalledTimes(1);
    expect(results.notice).toBeUndefined();
  });
});

describe("assistant : un nom retiré, une notion qui reste", () => {
  it("the search goes without the name, and the tool result tells the model so", async () => {
    const { search, lib } = library();
    const searchLegalLibrary = createRemoteLegalSearch(lib, deps);
    const tools = buildAgentTools({ searchLegalLibrary } as never) as unknown as Record<string, { execute: (i: unknown, o: unknown) => Promise<Record<string, unknown>> }>;
    const out = await tools.chercher_bibliotheque_juridique!.execute({ query: "responsabilité du fait des choses arrêt Teffaine" }, { toolCallId: "t", messages: [] });
    const sent = search.mock.calls[0]![0];
    expect(sent).not.toContain("Teffaine");
    expect(String(out.avertissement)).toContain(`la recherche a porté sur « ${sent} »`);
    expect(String(out.avertissement)).toContain("Dis-le à l'avocat");
    // Sans nom : pas d'avertissement.
    const plain = await tools.chercher_bibliotheque_juridique!.execute({ query: "préavis de démission" }, { toolCallId: "t2", messages: [] });
    expect(plain.avertissement).toBeUndefined();
  });

  it("the warning is kept when the case-law notice is also returned", async () => {
    const { lib } = library();
    const tools = buildAgentTools({ searchLegalLibrary: createRemoteLegalSearch(lib, deps), legalCaseLawPending: true } as never) as unknown as Record<string, { execute: (i: unknown, o: unknown) => Promise<Record<string, unknown>> }>;
    const out = await tools.chercher_bibliotheque_juridique!.execute({ query: "responsabilité du fait des choses arrêt Teffaine" }, { toolCallId: "t", messages: [] });
    expect(String(out.avertissement)).toContain("la recherche a porté sur");
    expect(String(out.coverageNotice)).toContain("jurisprudence");
  });
});
