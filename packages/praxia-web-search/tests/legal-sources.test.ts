import { describe, expect, it } from "vitest";

import {
  CanLIIConnector,
  DEFAULT_LEGAL_CONNECTORS,
  EurLexConnector,
  LegifranceConnector,
  searchAllLegalSources,
} from "../src/index.js";

describe("Legal source connectors (V1 stubs)", () => {
  it("DEFAULT_LEGAL_CONNECTORS contient Légifrance, CanLII, EUR-Lex", () => {
    const ids = DEFAULT_LEGAL_CONNECTORS.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["legifrance", "canlii", "eur_lex"]));
  });

  it("chaque connecteur déclare un domaine whitelisté", async () => {
    for (const c of DEFAULT_LEGAL_CONNECTORS) {
      expect(c.domain).toMatch(/\./);
      const hits = await c.search("test");
      expect(hits).toEqual([]); // stubs V1
    }
  });
});

describe("searchAllLegalSources", () => {
  it("agrège les résultats des connecteurs (vides en V1)", async () => {
    const r = await searchAllLegalSources("contrat civil");
    expect(r).toEqual([]);
  });

  it("survit à un connecteur qui throw", async () => {
    const broken = new LegifranceConnector();
    // Patch directe pour simuler crash
    broken.search = () => Promise.reject(new Error("network down"));
    const r = await searchAllLegalSources("q", [
      broken,
      new CanLIIConnector(),
      new EurLexConnector(),
    ]);
    expect(r).toEqual([]);
  });
});
