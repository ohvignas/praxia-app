import { describe, it, expect } from "vitest";
import { detectsAdverseThesis } from "../adverse-thesis";

const SALARIE = {
  clientName: "Durand, Marc (itération 3)",
  clientRole: "demandeur" as const,
  opposingParty: "Ateliers Rhône-Mécanique SAS",
  court: "Conseil de prud'hommes de Lyon",
};

// Extrait du brouillon de l'itération 3 (client salarié demandeur).
const ITERATION_3 = `Pour Durand, Marc (itération 3), partie demanderesse

I. RAPPEL DES FAITS ET DE LA PROCÉDURE
Le 3 octobre 2026, la société a notifié un licenciement pour faute grave [1].

II. DISCUSSION
Les faits allégués constituent des manquements graves. Il est demandé à la juridiction de prononcer la reconnaissance de la faute grave.

III. PAR CES MOTIFS
Il est demandé au Conseil de prud'hommes de Lyon :
- De déclarer le licenciement de M. Durand pour faute grave.
- De condamner la société au paiement de l'indemnité de préavis.`;

const BON = `III. PAR CES MOTIFS
- Dire que le licenciement de M. Durand est dépourvu de cause réelle et sérieuse et ne repose pas sur une faute grave.
- Condamner la société Ateliers Rhône-Mécanique SAS à payer l'indemnité de préavis.
- Débouter la société Ateliers Rhône-Mécanique SAS de ses demandes.`;

describe("detectsAdverseThesis", () => {
  it("cas de l'itération 3 : le dispositif demande de retenir la faute grave → détecté", () => {
    expect(detectsAdverseThesis(ITERATION_3, SALARIE)).toBe(true);
  });

  it("dispositif seul : « déclarer le licenciement de M. Durand pour faute grave » → détecté", () => {
    expect(detectsAdverseThesis("PAR CES MOTIFS\n- De déclarer le licenciement de M. Durand pour faute grave.", SALARIE)).toBe(true);
  });

  it("brouillon qui sert le salarié → rien", () => {
    expect(detectsAdverseThesis(BON, SALARIE)).toBe(false);
  });

  it("débouter ou condamner le client → détecté", () => {
    expect(detectsAdverseThesis("PAR CES MOTIFS\n- Débouter M. Durand de l'ensemble de ses demandes.", SALARIE)).toBe(true);
    const employeur = { ...SALARIE, clientName: "Ateliers Rhône-Mécanique SAS", clientRole: "defendeur" as const, opposingParty: "Durand, Marc" };
    expect(detectsAdverseThesis("PAR CES MOTIFS\n- Condamner la société Ateliers Rhône-Mécanique SAS à payer 10 000 €.", employeur)).toBe(true);
    expect(detectsAdverseThesis("PAR CES MOTIFS\n- Débouter M. Durand de ses demandes.", employeur)).toBe(false);
  });

  it("client bénéficiaire d'une condamnation → rien", () => {
    expect(
      detectsAdverseThesis("PAR CES MOTIFS\n- Condamner la société à payer à M. Durand la somme de 8 550 €.", SALARIE),
    ).toBe(false);
  });

  it("texte vide → rien", () => {
    expect(detectsAdverseThesis("", SALARIE)).toBe(false);
  });

  it("fix 1 : négation après « faute grave » (salarié demandeur) → rien", () => {
    for (const line of [
      "- Dire et juger que la faute grave n'est pas caractérisée.",
      "- Constater que la faute grave alléguée n'est pas établie.",
      "- Dire que le licenciement pour faute grave est dépourvu de cause réelle et sérieuse.",
      "- Dire que la faute grave reprochée à M. Durand n'est pas démontrée ; condamner la société.",
    ]) {
      expect(detectsAdverseThesis(`PAR CES MOTIFS\n${line}`, SALARIE)).toBe(false);
    }
  });

  it("fix 1 : la faute grave validée reste détectée, même suivie d'une autre demande", () => {
    expect(detectsAdverseThesis("PAR CES MOTIFS\n- Dire et juger que la faute grave est caractérisée.", SALARIE)).toBe(true);
    expect(detectsAdverseThesis("PAR CES MOTIFS\n- Reconnaître la faute grave de M. Durand.", SALARIE)).toBe(true);
    expect(
      detectsAdverseThesis("PAR CES MOTIFS\n- Dire que la faute grave est établie.\n- Débouter la société de ses demandes, sans frais.", SALARIE),
    ).toBe(true);
  });

  it("fix 1 : « débouter la société de sa demande contre M. Durand » → rien", () => {
    expect(
      detectsAdverseThesis("PAR CES MOTIFS\n- Débouter la société de sa demande reconventionnelle contre M. Durand.", SALARIE),
    ).toBe(false);
  });
});
