import { describe, it, expect } from "vitest";
import { systemPrompt, LEGAL_ANSWER_RULES, UNVERIFIED_SOURCE_NOTICE } from "../../../src/api/v1/praxia/agent/prompts";

describe("systemPrompt", () => {
  it("se présente comme Praxia", () => {
    expect(systemPrompt()).toContain("Praxia");
  });

  it("global (sans scope) : portée tout le cabinet", () => {
    const p = systemPrompt();
    expect(p).toMatch(/tout le cabinet/i);
    expect(p).not.toMatch(/UNIQUEMENT si/i);
  });

  it("désambiguïse : id technique pour les outils, référence pour l'affichage", () => {
    const p = systemPrompt();
    // Les outils d'ouverture prennent l'id technique (ou la référence exacte,
    // résolue par l'executor) — et n'inventent JAMAIS d'identifiant.
    expect(p).toMatch(/id technique/i);
    expect(p).toMatch(/n'invente jamais d'identifiant/i);
    expect(p).toMatch(/résolu automatiquement/i);
    // …et l'interdiction d'affichage ne doit plus dire « révèle » (ambigu avec
    // le passage en argument d'outil) mais « affiche ».
    expect(p).not.toMatch(/révèle/i);
    expect(p).toMatch(/affiche/i);
  });

  it("impose le format de citation des pièces : [Pièce: nom — p. X]", () => {
    expect(systemPrompt()).toContain("[Pièce: nom — p. X]");
    expect(systemPrompt({ caseId: "seed-case-0190" })).toContain("[Pièce: nom — p. X]");
  });

  it("forbids repeating the greeting", () => {
    expect(systemPrompt()).toMatch(/une seule fois|ne répète pas/i);
  });

  it("scopé dossier : limite au dossier courant SANS exposer l'id interne", () => {
    const p = systemPrompt({ caseId: "seed-case-0190" });
    expect(p).not.toContain("seed-case-0190");
    expect(p).toMatch(/dossier courant/i);
    expect(p).toMatch(/UNIQUEMENT si l'avocat le demande/i);
  });

  it("sans affaire : dit qu'aucune affaire n'est ouverte", () => {
    const p = systemPrompt();
    expect(p).toMatch(/aucune affaire/i);
    expect(p).toMatch(/ne prétends pas/i);
  });

  it("avec affaire : oriente vers chercher_dans_ce_dossier et consulter_affaire", () => {
    const p = systemPrompt({ caseId: "seed-case-0190" });
    expect(p).not.toContain("seed-case-0190");
    expect(p).toMatch(/chercher_dans_ce_dossier/);
    expect(p).toMatch(/consulter_affaire/);
    expect(p).toMatch(/0 pièce|pièce/i);
  });

  it("portée dossier : plus d'invitation à « OUVRIR » ni à « annoncer », lire_piece présent", () => {
    const p = systemPrompt({ caseId: "c1" });
    expect(p).not.toMatch(/OUVRIR des éléments/);
    expect(p).not.toMatch(/annonce clairement/);
    expect(p).toContain("N'écris jamais le nom d'un outil dans ta réponse.");
    expect(p).toContain("lire_piece");
    expect(p).toContain("Avant toute création (dossier, document), demande confirmation à l'avocat.");
  });

  it("droit général : plus de consigne de refus, consigne de réponse et d'avertissement présente", () => {
    for (const scope of [undefined, { caseId: "c1" }]) {
      const p = systemPrompt(scope);
      expect(p).not.toContain("Si tu n'as pas l'information, dis-le.");
      expect(p).toContain("Ne conseille jamais de consulter un avocat");
      expect(p).toContain("Source non vérifiée dans la bibliothèque : à confirmer.");
    }
  });

  it("droit général : réponse concrète exigée, renvoi vers un confrère interdit", () => {
    for (const scope of [undefined, { caseId: "c1" }]) {
      const p = systemPrompt(scope);
      expect(p).toContain("réponse CONCRÈTE");
      expect(p).toContain("Ne renvoie jamais l'avocat vers un confrère");
    }
  });

  it("lot 4 F-4 : un seul jeu de règles de droit, identique pour le chat d'affaire et le panneau global", () => {
    const rules = LEGAL_ANSWER_RULES;
    expect(systemPrompt()).toContain(rules);
    expect(systemPrompt({ caseId: "c1" })).toContain(rules);
    expect(rules).toContain(UNVERIFIED_SOURCE_NOTICE);
    expect(UNVERIFIED_SOURCE_NOTICE).toBe("Source non vérifiée dans la bibliothèque : à confirmer.");
  });

  it("lot 4 F-4 : droit français uniquement, jamais « la plupart des législations », chiffre non vérifié jamais présenté comme certain", () => {
    expect(LEGAL_ANSWER_RULES).toMatch(/droit français/);
    expect(LEGAL_ANSWER_RULES).toContain("dans la plupart des législations");
    expect(LEGAL_ANSWER_RULES).toMatch(/N'écris jamais « dans la plupart des législations »/);
    expect(LEGAL_ANSWER_RULES).toMatch(/jamais comme certain/);
  });

  it("lot 5 F-1 : montants, formules, barèmes, dates de réforme non sourcés présentés « à vérifier », jamais une indemnité calculée affirmée", () => {
    for (const re of [/montant/, /formule de calcul/, /barème/, /réforme/, /à vérifier/, /indemnité calculée/, /sans formule légale/, /N'invente jamais/]) {
      expect(LEGAL_ANSWER_RULES).toMatch(re);
    }
    expect(LEGAL_ANSWER_RULES).toContain(UNVERIFIED_SOURCE_NOTICE);
  });

  it("chaque phrase chiffrée cite elle-même l'article, sans renvoyer à une phrase précédente", () => {
    expect(LEGAL_ANSWER_RULES).toContain(
      "Chaque phrase qui donne un chiffre, une durée ou un montant tiré d'un texte cite elle-même l'article",
    );
    expect(LEGAL_ANSWER_RULES).toContain("Ne renvoie pas à un article cité dans une phrase précédente.");
    expect(systemPrompt()).toContain("cite elle-même l'article");
  });

  it("lot 5 F-1 : aucune règle de droit codée en dur dans le prompt (ni article, ni fraction, ni date de réforme)", () => {
    expect(LEGAL_ANSWER_RULES).not.toMatch(/[LRD]\.?\s?\d{3,4}-\d/);
    expect(LEGAL_ANSWER_RULES).not.toMatch(/\d\s*\/\s*\d/);
    expect(LEGAL_ANSWER_RULES).not.toMatch(/\b(?:19|20)\d{2}\b/);
  });

  it("lot 4 F-4 : sans affaire, une question de droit reçoit une réponse (pas seulement « aucune affaire »)", () => {
    expect(systemPrompt()).toMatch(/question de droit/);
  });

  it("lot 4 F-1 : en affaire, jamais conclure à l'absence d'une info sans chercher dans les pièces", () => {
    const p = systemPrompt({ caseId: "c1" });
    expect(p).toMatch(/Ne conclus JAMAIS qu'une information est absente/);
    expect(p).toMatch(/fiche de l'affaire ne contient que ce que l'avocat a saisi/);
  });
});
