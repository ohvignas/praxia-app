// packages/praxia-legal-knowledge/src/source-authority.test.ts
import { describe, expect, it } from "vitest";
import { sourceAuthorityTier } from "./source-authority.js";

describe("sourceAuthorityTier", () => {
  it("classe la loi/Code (statute) avant le décret/arrêté (regulation)", () => {
    const code = sourceAuthorityTier({ sourceKind: "statute", citation: "Code du travail, art. L1234-1" });
    const decret = sourceAuthorityTier({ sourceKind: "regulation", citation: "Décret n°60-425 du 4 mai 1960, art. 38" });
    expect(code).toBeLessThan(decret);
  });

  it("constit = même tier haut que statute ; convention et case_law entre les deux", () => {
    expect(sourceAuthorityTier({ sourceKind: "constit" })).toBe(0);
    expect(sourceAuthorityTier({ sourceKind: "statute" })).toBe(0);
    expect(sourceAuthorityTier({ sourceKind: "convention" })).toBe(1);
    expect(sourceAuthorityTier({ sourceKind: "case_law" })).toBe(2);
    expect(sourceAuthorityTier({ sourceKind: "regulation" })).toBe(3);
  });

  it("rétrograde une citation « Arrêté … » même sans sourceKind fiable", () => {
    expect(sourceAuthorityTier({ sourceKind: "statute", citation: "Arrêté du 13 novembre 1973, art. Annexe art. 43" })).toBe(3);
  });

  it("source inconnue → tier le plus bas", () => {
    expect(sourceAuthorityTier({ sourceKind: null, citation: null })).toBe(4);
  });
});
