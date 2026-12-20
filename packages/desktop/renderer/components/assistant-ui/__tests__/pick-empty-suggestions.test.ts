import { describe, it, expect } from "vitest";
import { pickEmptySuggestions } from "../thread";

describe("pickEmptySuggestions (état vide du chat par portée)", () => {
  it("portée bibliothèque (jurisdictionId sans caseId) → questions de droit pur, zéro suggestion cabinet/dossiers", () => {
    const s = pickEmptySuggestions(undefined, "FR");
    expect(s.length).toBeGreaterThan(0);
    const joined = s.join(" | ").toLowerCase();
    expect(joined).not.toContain("dossier");
    expect(joined).not.toContain("cabinet");
    expect(joined).not.toContain("échéances");
  });

  it("portée dossier (caseId) prioritaire même si jurisdictionId fourni", () => {
    expect(pickEmptySuggestions("case-1", "FR")).toContain("Résume cette affaire");
  });

  it("portée cabinet (aucun scope) → suggestions transverses", () => {
    expect(pickEmptySuggestions(undefined, undefined)).toContain("Cherche une affaire par client");
  });
});
