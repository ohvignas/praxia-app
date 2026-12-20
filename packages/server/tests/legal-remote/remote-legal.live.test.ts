// Test d'intégration RÉEL contre `praxia-legal-api` (sauté par défaut).
// Lancer : PRAXIA_LEGAL_API_LIVE=1 vitest run tests/legal-remote/remote-legal.live.test.ts
// Jeton : PRAXIA_LEGAL_API_TOKEN ou ~/.praxia/legal-api-token (jamais affiché).
import { describe, expect, it } from "vitest";
import { createRemoteLegalSearchService } from "../../src/legal-remote/remote-search";

const live = process.env.PRAXIA_LEGAL_API_LIVE === "1";

describe.skipIf(!live)("praxia-legal-api (réel)", () => {
  it("question fictive de droit du travail, pseudonymisée, renvoie des sources citables", async () => {
    const service = createRemoteLegalSearchService(process.env);
    expect(service).not.toBeNull();
    expect(await service!.available()).toBe(true);
    const results = await service!.search({
      query:
        "Maître Jeanne Dupuis, client M. Karim Benali : quel préavis en cas de licenciement pour faute grave selon le Code du travail ?",
      limit: 5,
    });
    console.log(
      JSON.stringify(results.map((r) => ({ citation: r.citation, url: r.url, articleNumber: r.articleNumber })), null, 2),
    );
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(r.citation.length).toBeGreaterThan(0);
      expect(r.url).toMatch(/^https:\/\//);
    }
  }, 60_000);
});
