import { describe, it, expect } from "vitest";
import { computeDeadline } from "../src/deadline";

describe("computeDeadline", () => {
  it("ajoute les jours calendaires", () => {
    expect(computeDeadline("2026-06-01", 15)).toEqual({ echeance: "2026-06-16", libelle: "16 juin 2026" });
  });
  it("traverse un changement de mois", () => {
    expect(computeDeadline("2026-06-20", 15).echeance).toBe("2026-07-05");
  });
  it("rejette une date invalide", () => {
    expect(() => computeDeadline("pas-une-date", 5)).toThrow();
  });
  it("rejette un nombre de jours non entier", () => {
    expect(() => computeDeadline("2026-06-01", 1.5)).toThrow(/jours invalide/);
  });
});
