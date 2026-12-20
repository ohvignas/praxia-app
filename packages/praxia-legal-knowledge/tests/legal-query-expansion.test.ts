import { describe, expect, it } from "vitest";

import { expandQueryTerms } from "../src/legal-query-expansion.js";

describe("expandQueryTerms", () => {
  it("« faute » n'amène PAS le champ lexical pénal (crime/délit) — il polluait les requêtes de droit du travail (« faute grave » → renvoyait Code pénal)", () => {
    const out = expandQueryTerms(["faute"]);
    expect(out).not.toContain("crime");
    expect(out).not.toContain("delit");
    expect(out).not.toContain("infraction");
    expect(out).not.toContain("contravention");
  });

  it("« faute » garde le champ responsabilité civile (recall utile)", () => {
    const out = expandQueryTerms(["faute"]);
    expect(out).toContain("responsabilite");
    expect(out).toContain("prejudice");
  });

  it("« infraction » garde son groupe pénal (non régressé)", () => {
    const out = expandQueryTerms(["infraction"]);
    expect(out).toContain("delit");
    expect(out).toContain("crime");
  });

  it("inclut toujours le terme original", () => {
    expect(expandQueryTerms(["bail"])).toContain("bail");
  });
});
