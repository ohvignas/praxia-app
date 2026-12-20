import { describe, it, expect } from "vitest";
import {
  extractSalientFacts,
  ensureFactsPreserved,
} from "../../../src/api/v1/praxia/agent/compaction/fact-guard.js";

describe("extractSalientFacts", () => {
  it("extrait les montants en euros", () => {
    const facts = extractSalientFacts("Le client doit 4500 EUR et 1 200,00 euros au cabinet.");
    expect(facts).toContainEqual(expect.stringContaining("4500 EUR"));
    expect(facts.some((f) => f.includes("euros"))).toBe(true);
  });

  it("extrait les montants avec symbole €", () => {
    const facts = extractSalientFacts("Provision de 3 500 € versee en aout.");
    expect(facts.some((f) => f.includes("€"))).toBe(true);
  });

  it("extrait les dates numeriques (JJ/MM/AAAA)", () => {
    const facts = extractSalientFacts("Audience fixee au 12/03/2026 par le tribunal.");
    expect(facts).toContain("12/03/2026");
  });

  it("extrait les dates ISO (AAAA-MM-JJ)", () => {
    const facts = extractSalientFacts("Delai expire le 2026-12-31.");
    expect(facts).toContain("2026-12-31");
  });

  it("extrait les dates textuelles francophones", () => {
    const facts = extractSalientFacts("Jugement rendu le 5 mars 2026 par la cour.");
    expect(facts).toContain("5 mars 2026");
  });

  it("extrait les references RG", () => {
    const facts = extractSalientFacts("Dossier RG 24/0190 devant le TGI.");
    expect(facts.some((f) => f.includes("RG"))).toBe(true);
  });

  it("extrait les references d articles de loi", () => {
    const facts = extractSalientFacts("En vertu de l'article L1234-1 du code civil.");
    expect(facts.some((f) => f.toLowerCase().includes("l1234-1"))).toBe(true);
  });

  it("extrait art. 700 (depens)", () => {
    const facts = extractSalientFacts("Condamne au titre de l'art. 700 CPC.");
    expect(facts.some((f) => f.includes("700"))).toBe(true);
  });

  it("renvoie tableau vide si aucun fait detectable", () => {
    const facts = extractSalientFacts("Bonjour, comment allez-vous ?");
    expect(facts).toHaveLength(0);
  });

  it("ne capture PAS les mots courants en no-/art- (faux positifs references)", () => {
    // "Notre"/"Nous"/"note" contiennent "no", "artisans" contient "art" : sans chiffre
    // apres le marqueur, rien ne doit etre capture (sinon l'annexe Faits bruts se pollue).
    const facts = extractSalientFacts(
      "Notre note indique que nous, artisans, avons aborde la partie principale.",
    );
    expect(facts).toHaveLength(0);
  });

  it("deduplication : meme fait plusieurs fois n apparait qu une fois", () => {
    const facts = extractSalientFacts("4500 EUR est du. Le montant de 4500 EUR reste impaye.");
    const matching = facts.filter((f) => f.includes("4500 EUR"));
    expect(matching).toHaveLength(1);
  });

  it("capture plusieurs faits dans une phrase juridique realiste", () => {
    const text =
      "Par jugement du 12/03/2026 (RG 24/0190), le tribunal a condamne la societe " +
      "a payer 15 000 EUR au titre de l'article L1234-1 du code du travail.";
    const facts = extractSalientFacts(text);
    // Doit trouver au moins : une date, un montant, une reference
    expect(facts.length).toBeGreaterThanOrEqual(3);
  });
});

describe("ensureFactsPreserved", () => {
  it("renvoie le resume inchange si tous les faits sont presents", () => {
    const summary = "Resume : 4500 EUR, date 12/03/2026, RG 24/0190.";
    const sources = ["Le client doit 4500 EUR (RG 24/0190), audience 12/03/2026."];
    expect(ensureFactsPreserved(summary, sources)).toBe(summary);
  });

  it("re-injecte un montant manquant dans une section Faits bruts", () => {
    const summary = "L'affaire porte sur un litige entre les parties.";
    const sources = ["Le montant reclame est de 8 000 EUR."];
    const result = ensureFactsPreserved(summary, sources);
    expect(result).toContain("## Faits bruts (preserves)");
    expect(result).toContain("8 000 EUR");
    expect(result).toContain(summary);
  });

  it("re-injecte une date manquante", () => {
    const summary = "Audience prevue prochainement.";
    const sources = ["Audience fixee au 15/06/2026."];
    const result = ensureFactsPreserved(summary, sources);
    expect(result).toContain("15/06/2026");
  });

  it("renvoie le resume vide tel quel (pas de fabrication)", () => {
    const result = ensureFactsPreserved("", ["Montant 4500 EUR."]);
    expect(result).toBe("");
  });

  it("renvoie le resume blanc tel quel (trim vide)", () => {
    const result = ensureFactsPreserved("   ", ["Montant 4500 EUR."]);
    expect(result).toBe("   ");
  });

  it("gere plusieurs sources concatenees", () => {
    const summary = "Accord partiel sur le principe.";
    const sources = [
      "Le 12/03/2026 : premiere audience.",
      "Montant propose : 2 500 EUR.",
    ];
    const result = ensureFactsPreserved(summary, sources);
    expect(result).toContain("12/03/2026");
    expect(result).toContain("2 500 EUR");
  });

  it("n ajoute pas de section si aucun fait detectable dans les sources", () => {
    const summary = "Discussion generale sur la strategie.";
    const sources = ["Bonjour, on a parle de la situation."];
    const result = ensureFactsPreserved(summary, sources);
    expect(result).toBe(summary);
    expect(result).not.toContain("## Faits bruts");
  });
});
