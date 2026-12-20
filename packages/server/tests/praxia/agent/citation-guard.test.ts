import { describe, it, expect } from "vitest";
import {
  checkCitations,
} from "../../../src/api/v1/praxia/agent/citation-guard";

const src = (...r: Array<Record<string, unknown>>) => [JSON.stringify({ count: r.length, results: r })];
const status = (res: ReturnType<typeof checkCitations>, el: string) =>
  res.items.find((i) => i.element.includes(el))?.status;

describe("citation-guard : 4 cas réels (fixtures fictives)", () => {
  it("Q4 : taux 10 %/20 % absents des extraits -> non vérifié", () => {
    const sources = src({ citation: "Code du travail, art. L3121-36", title: "Heures supplémentaires", snippet: "Les heures supplémentaires donnent lieu à une majoration de salaire." });
    const r = checkCitations("La majoration est de 10 % puis 20 % (art. L3121-36).", sources);
    expect(status(r, "10 %")).toBe("non_vérifié");
    expect(status(r, "20 %")).toBe("non_vérifié");
    expect(status(r, "L3121-36")).toBe("vérifié");
  });

  it("Q1 bis : L. 1331-2 non renvoyé (l'extrait attribue le délai à L. 1232-2)", () => {
    const sources = src({ citation: "Code du travail, art. L1232-2", title: "Convocation", snippet: "L'entretien préalable ne peut avoir lieu moins de cinq jours ouvrables après la convocation." });
    const r = checkCitations("Selon L. 1331-2, l'entretien a lieu après 5 jours.", sources);
    expect(status(r, "1331-2")).toBe("non_vérifié");
    expect(status(r, "5 jours")).toBe("vérifié");
    expect(r.items.find((i) => i.kind === "article")?.normalized).toBe("L1331-2");
  });

  it("Q1 : arrêt Constant 1980 absent des extraits -> bloqué", () => {
    const sources = src({ citation: "Code du travail, art. L1232-1", title: "Cause réelle", snippet: "Tout licenciement est justifié par une cause réelle et sérieuse." });
    const r = checkCitations("Voir l'arrêt Constant, Cass. soc. 22 avr. 1980.", sources);
    expect(r.items.filter((i) => i.kind === "jurisprudence")).toHaveLength(1);
    expect(r.items.find((i) => i.kind === "jurisprudence")?.status).toBe("bloqué");
    expect(r.hasIssues).toBe(true);
  });

  it("Q3 : « 3 à 5 mois » présent dans les extraits -> vérifié ; « 0 à 3 mois » -> non vérifié", () => {
    const sources = src({ citation: "Code du travail, art. L1235-3", title: "Barème", snippet: "Une indemnité comprise entre 3 mois et 5 mois de salaire brut." });
    expect(status(checkCitations("L'indemnité est de 3 à 5 mois (L. 1235-3).", sources), "3 à 5 mois")).toBe("vérifié");
    expect(status(checkCitations("L'indemnité est de 0 à 3 mois (L. 1235-3).", sources), "0 à 3 mois")).toBe("non_vérifié");
  });
});

describe("citation-guard : extraction et normalisation", () => {
  it("normalise espaces, points, tirets et mots de nombre", () => {
    const sources = src({ citation: "art. L1235-3", title: "t", snippet: "préavis de deux mois, 30 jours calendaires" });
    const r = checkCitations("Article L 1235‑3 ; art. l.1235-3 ; 2 mois ; 30 jours.", sources);
    const arts = r.items.filter((i) => i.kind === "article");
    expect(arts.length).toBeGreaterThan(0);
    expect(arts.every((i) => i.normalized === "L1235-3" && i.status === "vérifié")).toBe(true);
    expect(status(r, "2 mois")).toBe("vérifié");
    expect(status(r, "30 jours")).toBe("vérifié");
  });

  it("articleNumber du résultat vaut citation", () => {
    const r = checkCitations("Voir R. 1234-2.", src({ articleNumber: "R1234-2", title: "t", snippet: "x" }));
    expect(status(r, "1234-2")).toBe("vérifié");
  });

  it("jurisprudence : pourvoi ou date présents dans les extraits -> vérifié", () => {
    const sources = src({ citation: "Cass. soc., 25 mai 2022, n° 21-12.345", title: "Arrêt fictif", snippet: "Cass. soc. 25 mai 2022." });
    expect(status(checkCitations("Cass. soc., 25 mai 2022, n° 21-12.345", sources), "21-12.345")).toBe("vérifié");
    expect(status(checkCitations("Cass. soc. 25/05/2022", sources), "2022")).toBe("vérifié");
    expect(status(checkCitations("Cass. soc., 3 juin 2019, n° 18-11.111", sources), "2019")).toBe("bloqué");
  });

  it("les chiffres de la question de l'utilisateur sont des sources", () => {
    const r = checkCitations("Avec 5 ans d'ancienneté, le préavis est à vérifier.", [], "Mon client a 5 ans d'ancienneté");
    expect(r.hasIssues).toBe(false);
  });
});

describe("citation-guard : faux positifs", () => {
  it("aucun signalement quand tout est dans les extraits", () => {
    const sources = src({ citation: "Code du travail, art. L1234-1", title: "Préavis", snippet: "Préavis d'un mois, ou de 2 mois après 2 ans. Majoration de 25 %." });
    const r = checkCitations("Selon l'article L. 1234-1, préavis de 1 mois, ou 2 mois ; majoration de 25 %.", sources);
    expect(r.hasIssues).toBe(false);
    expect(r.items.length).toBeGreaterThan(0);
  });

  it("texte sans citation, dates ordinaires et numéros de téléphone : rien", () => {
    const r = checkCitations("RDV le 22 avril 2025 au 12 rue de la Paix, tél 01 23 45 67 89. Un jour viendra.", []);
    expect(r.items).toEqual([]);
    expect(r.hasIssues).toBe(false);
  });
});

