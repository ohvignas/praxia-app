import { describe, expect, it } from "vitest";

import { classifyQueryDomain, codeTitleMatchesDomain } from "./legal-domain.js";

describe("classifyQueryDomain", () => {
  it("route les notions du travail vers le Code du travail", () => {
    expect(classifyQueryDomain("rupture conventionnelle")).toBe("Code du travail");
    expect(classifyQueryDomain("indemnité de licenciement")).toBe("Code du travail");
    expect(classifyQueryDomain("congés payés acquisition")).toBe("Code du travail");
    expect(classifyQueryDomain("durée légale du travail 35 heures")).toBe("Code du travail");
  });

  it("route les notions civiles vers le Code civil", () => {
    expect(classifyQueryDomain("preuve par tous moyens")).toBe("Code civil");
    expect(classifyQueryDomain("vice caché de la chose vendue")).toBe("Code civil");
    expect(classifyQueryDomain("prescription quinquennale")).toBe("Code civil");
  });

  it("route les notions pénales vers le Code pénal", () => {
    expect(classifyQueryDomain("légitime défense")).toBe("Code pénal");
    expect(classifyQueryDomain("escroquerie définition")).toBe("Code pénal");
  });

  it("est insensible aux accents et à la casse", () => {
    expect(classifyQueryDomain("LEGITIME DEFENSE")).toBe("Code pénal");
    expect(classifyQueryDomain("congés payés")).toBe(classifyQueryDomain("conges payes"));
  });

  it("retourne null quand aucun mot-clé connu (dégradation propre)", () => {
    expect(classifyQueryDomain("xyz truc inconnu")).toBeNull();
    expect(classifyQueryDomain("")).toBeNull();
  });
});

describe("codeTitleMatchesDomain", () => {
  it("matche par préfixe replié, tolère le point final du pack", () => {
    expect(codeTitleMatchesDomain("Code du travail", "Code du travail")).toBe(true);
    expect(codeTitleMatchesDomain("Code de la sécurité sociale.", "Code de la securite sociale")).toBe(true);
    expect(codeTitleMatchesDomain("Code de la santé publique", "Code du travail")).toBe(false);
  });

  it("false si domaine null ou codeTitle absent", () => {
    expect(codeTitleMatchesDomain("Code du travail", null)).toBe(false);
    expect(codeTitleMatchesDomain(null, "Code du travail")).toBe(false);
  });
});
