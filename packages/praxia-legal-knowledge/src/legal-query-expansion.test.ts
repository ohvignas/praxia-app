import { describe, it, expect } from "vitest";
import { expandQueryTerms } from "./legal-query-expansion.js";

describe("expandQueryTerms", () => {
  it("ajoute les synonymes juridiques d'un terme", () => {
    const out = expandQueryTerms(["resiliation"]);
    expect(out).toContain("resiliation");
    expect(out).toContain("rupture"); // résiliation ↔ rupture
    expect(out).toContain("conge"); // bail : congé
  });

  it("dédoublonne et laisse passer les termes sans synonyme", () => {
    expect(expandQueryTerms(["contrat"])).toContain("contrat");
    const out = expandQueryTerms(["preavis"]);
    expect(new Set(out).size).toBe(out.length);
  });

  it("borne l'expansion (pas plus de MAX_EXPANSION termes)", () => {
    expect(
      expandQueryTerms(["resiliation", "preavis", "bail"]).length,
    ).toBeLessThanOrEqual(24);
  });
});
