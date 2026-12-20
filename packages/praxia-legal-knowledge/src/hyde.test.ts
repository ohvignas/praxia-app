import { describe, expect, it } from "vitest";

import { buildHydePrompt, sanitizeHydeOutput, combineQueryWithHyde, shouldUseHyde } from "./hyde.js";

describe("shouldUseHyde", () => {
  it("active HyDE sur une requête conceptuelle (≥2 mots de contenu)", () => {
    expect(shouldUseHyde("congés payés acquisition")).toBe(true);
    expect(shouldUseHyde("rupture conventionnelle")).toBe(true);
  });

  it("skip les requêtes triviales (trop courtes)", () => {
    expect(shouldUseHyde("vol")).toBe(false);
    expect(shouldUseHyde("abc")).toBe(false);
  });

  it("skip une référence d'article explicite (le match exact est meilleur)", () => {
    expect(shouldUseHyde("article L1237-11")).toBe(false);
    expect(shouldUseHyde("art. 1240 code civil")).toBe(false);
  });
});

describe("sanitizeHydeOutput", () => {
  it("retire les balises <think> et le raisonnement anglais en tête", () => {
    const raw =
      "First, I need to recall French labor law.\n<think>reasoning here</think>\nLe salarié a droit à un congé de deux jours et demi ouvrables par mois de travail effectif.";
    const out = sanitizeHydeOutput(raw);
    expect(out).toContain("deux jours et demi");
    expect(out).not.toMatch(/First, I need|<think>|reasoning here/i);
  });

  it("retire les puces et méta-préfixes", () => {
    const raw = "Voici l'article :\n- Le salaire minimum de croissance est fixé par décret.";
    const out = sanitizeHydeOutput(raw);
    expect(out).toBe("Le salaire minimum de croissance est fixé par décret.");
  });

  it("retourne \"\" si rien d'exploitable", () => {
    expect(sanitizeHydeOutput("Okay")).toBe("");
    expect(sanitizeHydeOutput("   ")).toBe("");
  });
});

describe("combineQueryWithHyde", () => {
  it("combine requête + pseudo-doc (style query2doc)", () => {
    expect(combineQueryWithHyde("smic", "Le salaire minimum de croissance...")).toBe(
      "smic\nLe salaire minimum de croissance...",
    );
  });
  it("pseudo-doc vide → requête seule", () => {
    expect(combineQueryWithHyde("smic", "")).toBe("smic");
    expect(combineQueryWithHyde("smic", "   ")).toBe("smic");
  });
});

describe("buildHydePrompt", () => {
  it("inclut le sujet et demande un article sans raisonnement", () => {
    const p = buildHydePrompt("congés payés");
    expect(p).toContain("congés payés");
    expect(p).toMatch(/article/i);
    expect(p).toContain("/no_think");
  });
});
