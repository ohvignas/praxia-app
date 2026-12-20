import { describe, it, expect } from "vitest";
import { isUnfulfilledToolIntent } from "../../../src/api/v1/praxia/agent/turn-continuation";

const TOOLS = ["consulter_affaire", "lire_piece"] as const;

describe("isUnfulfilledToolIntent", () => {
  it.each([
    ["Je vais utiliser l'outil consulter_affaire.", true],
    ["Je vais rechercher les faits… Veuillez patienter pendant la recherche.", true],
    ["Veuillez patienter, j'appelle lire_piece.", true],
    ["JE VAIS CONSULTER consulter_affaire", true],
    ["Le salaire de M. Durand est de 2 850 € brut [Pièce: lettre-licenciement.txt].", false],
    ["Je vais rechercher les faits. Le licenciement est daté du 20 septembre 2026, pour faute grave.", false],
    ["Bonjour. Je vais chercher dans les pièces.", true],
    ["", false],
  ])("%s → %s", (t, v) => expect(isUnfulfilledToolIntent(t, TOOLS)).toBe(v));
});
