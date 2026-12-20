import { describe, it, expect } from "vitest";
import { formatDateFr } from "../../../src/api/v1/praxia/agent/format-date-fr.js";

describe("formatDateFr (serveur)", () => {
  it("met une date ISO en toutes lettres", () => {
    expect(formatDateFr("2027-01-19")).toBe("19 janvier 2027");
    expect(formatDateFr("2026-09-01")).toBe("1er septembre 2026");
  });
  it("ignore l'heure d'un horodatage ISO", () => {
    expect(formatDateFr("2026-12-25T08:30:00.000Z")).toBe("25 décembre 2026");
  });
  it("rend la valeur telle quelle quand ce n'est pas une date", () => {
    expect(formatDateFr("bientôt")).toBe("bientôt");
  });
});
