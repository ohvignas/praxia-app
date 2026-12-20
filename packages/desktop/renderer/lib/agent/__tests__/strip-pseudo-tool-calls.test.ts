import { describe, it, expect } from "vitest";
import { hideOpenEmphasis, stripPseudoToolCalls } from "../strip-pseudo-tool-calls";

describe("stripPseudoToolCalls (affichage)", () => {
  it("n'affiche jamais « [appel chercher_dans_ce_dossier] », même enregistré dans un ancien fil", () => {
    expect(
      stripPseudoToolCalls("Je vais chercher les montants… [appel chercher_dans_ce_dossier] [appel chercher_dans_ce_dossier]").trim(),
    ).toBe("Je vais chercher les montants…");
    expect(stripPseudoToolCalls("[Appel de l'outil lire_piece : lettre.txt]Suite")).toBe("Suite");
  });

  it("garde les citations de pièces complètes", () => {
    expect(stripPseudoToolCalls("Salaire 2 850 € [Pièce: lettre.txt — p. 1].")).toBe("Salaire 2 850 € [Pièce: lettre.txt — p. 1].");
  });

  it("masque une citation ou un appel pas encore fermés en fin de texte (flux en cours)", () => {
    expect(stripPseudoToolCalls("Faits reprochés [Pièce: lettre-licenc")).toBe("Faits reprochés ");
    expect(stripPseudoToolCalls("Je cherche [appel cherch")).toBe("Je cherche ");
  });

  it("laisse un crochet ordinaire", () => {
    expect(stripPseudoToolCalls("Montant [à compléter] ici")).toBe("Montant [à compléter] ici");
  });
});

describe("hideOpenEmphasis : pas d'astérisques orphelins pendant le flux (UX-15)", () => {
  it("un « ** » seul en début de flux est masqué", () => {
    expect(hideOpenEmphasis("**")).toBe("");
    expect(hideOpenEmphasis("*")).toBe("");
    expect(hideOpenEmphasis("Intro\n\n**")).toBe("Intro\n\n");
    expect(stripPseudoToolCalls("**")).toBe("");
  });

  it("un gras ouvert mais pas encore fermé est affiché sans ses astérisques", () => {
    expect(hideOpenEmphasis("**Réponse courte")).toBe("Réponse courte");
    expect(hideOpenEmphasis("Le **motif invoqué est la faute gr")).toBe("Le motif invoqué est la faute gr");
  });

  it("un gras ou un italique complets restent intacts", () => {
    expect(hideOpenEmphasis("**Réponse** courte")).toBe("**Réponse** courte");
    expect(hideOpenEmphasis("Texte en *italique*")).toBe("Texte en *italique*");
    expect(hideOpenEmphasis("Fin en **gras**")).toBe("Fin en **gras**");
  });

  it("une puce de liste en cours de frappe est masquée, une puce complète reste", () => {
    expect(hideOpenEmphasis("Points :\n*")).toBe("Points :\n");
    expect(hideOpenEmphasis("Points :\n* un\n* deux")).toBe("Points :\n* un\n* deux");
  });

  it("ne touche pas aux blocs de code ni au texte sans astérisque", () => {
    expect(hideOpenEmphasis("```\na ** b\n```")).toBe("```\na ** b\n```");
    expect(hideOpenEmphasis("```\na ** b")).toBe("```\na ** b");
    expect(hideOpenEmphasis("Rien de spécial.")).toBe("Rien de spécial.");
  });
});
