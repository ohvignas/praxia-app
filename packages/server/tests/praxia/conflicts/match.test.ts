import { describe, expect, it } from "vitest";

import { namesMatch, normalizeName } from "../../../src/api/v1/praxia/conflicts/match.js";

describe("normalizeName", () => {
  it("minuscules, sans accents, ponctuation et tirets en espaces, tokens de 4 lettres et plus", () => {
    expect(normalizeName("Jean-Pierre DUPONT")).toEqual(["jean", "pierre", "dupont"]);
    expect(normalizeName("M. Marc Durand")).toEqual(["marc", "durand"]);
  });

  it("retire les mots génériques (société, cabinet, maître)", () => {
    expect(normalizeName("Société Générale")).toEqual(["generale"]);
    expect(normalizeName("Maître Cabinet Dupont")).toEqual(["dupont"]);
  });

  it("ignore les mots de moins de 4 lettres", () => {
    expect(normalizeName("SAS Le Lys")).toEqual([]);
    expect(normalizeName("Le")).toEqual([]);
  });
});

describe("namesMatch", () => {
  it("accents et casse indifférents", () => {
    expect(namesMatch("Société Générale", "societe generale")).toBe(true);
  });

  it("ordre et tirets indifférents", () => {
    expect(namesMatch("Jean-Pierre Dupont", "Dupont Jean Pierre")).toBe(true);
  });

  it("forme juridique et article en plus ou en moins", () => {
    expect(namesMatch("SAS Le Lys", "Le Lys Bleu SARL")).toBe(true);
  });

  it("un mot court seul ne déclenche rien", () => {
    expect(namesMatch("Le", "Le Mans")).toBe(false);
    expect(namesMatch("SAS", "SAS Dupont")).toBe(false);
    expect(namesMatch("SAS Le", "SAS Le Lys")).toBe(false);
  });

  it("tolère une faute de frappe à partir de 6 lettres, exige l'égalité en dessous", () => {
    expect(namesMatch("Durand", "Durant")).toBe(true);
    expect(namesMatch("Morel", "Morin")).toBe(false);
  });

  it("au moins la moitié des mots du nom le plus court doivent correspondre", () => {
    expect(namesMatch("Marc Durand Lefebvre", "Durand Petit Roussel")).toBe(false);
    expect(namesMatch("Marc Durand", "M. Marc DURAND")).toBe(true);
  });

  it("deux noms de 2 mots ou plus : 2 mots en commun exigés (un prénom ou un mot partagé ne suffit pas)", () => {
    expect(namesMatch("Marc Durand", "Marc Dupont")).toBe(false);
    expect(namesMatch("Banque Populaire", "Banque Postale")).toBe(false);
    expect(namesMatch("Durand Marc", "Marc Durand")).toBe(true);
  });

  it("un seul mot en commun suffit si l'un des noms n'a qu'un mot significatif", () => {
    expect(namesMatch("Durand", "Marc Durand")).toBe(true);
    expect(namesMatch("Générale", "Société Générale")).toBe(true);
  });

  it("titre d'avocat (« Me », « Maître », « Mᵉ ») devant le nom ignoré", () => {
    expect(namesMatch("Me Li Wu", "Maître Li Wu")).toBe(true);
    expect(namesMatch("Me. Li Wu", "Li Wu")).toBe(true);
    expect(namesMatch("Maître Jean Dupont", "Me Dupont Jean")).toBe(true);
    expect(namesMatch("Mᵉ Li Wu", "Me Li Wu")).toBe(true);
    // Le titre seul ne fait pas un nom commun.
    expect(namesMatch("Me Li", "Maître Wu")).toBe(false);
    expect(namesMatch("Me Li Wu", "Me Bo Yu")).toBe(false);
  });

  it("deux noms sans rapport ne correspondent pas", () => {
    expect(namesMatch("Marie Dupont", "Ateliers Rhône-Mécanique")).toBe(false);
  });
});
