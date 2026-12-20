import { describe, it, expect } from "vitest";
import { formatDateFr, formatDateShortFr, formatRelativeFr } from "../format-date-fr";

const NOW = new Date(2026, 10, 13, 12, 0, 0); // 13 nov. 2026, midi (heure locale)
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();
const MIN = 60_000;
const H = 60 * MIN;

describe("formatRelativeFr", () => {
  it("à l'instant sous une minute", () => {
    expect(formatRelativeFr(ago(20_000), NOW)).toBe("à l'instant");
  });
  it("minutes", () => {
    expect(formatRelativeFr(ago(5 * MIN), NOW)).toBe("il y a 5 min");
  });
  it("heures", () => {
    expect(formatRelativeFr(ago(H), NOW)).toBe("il y a 1 h");
    expect(formatRelativeFr(ago(5 * H + 10 * MIN), NOW)).toBe("il y a 5 h");
  });
  it("hier", () => {
    expect(formatRelativeFr(ago(30 * H), NOW)).toBe("hier");
  });
  it("sinon jour et mois abrégé", () => {
    expect(formatRelativeFr(new Date(2026, 10, 12, 12, 0, 0).toISOString(), new Date(2026, 10, 20, 12, 0, 0))).toBe("12 nov.");
  });
  it("un horodatage futur ne devient pas négatif", () => {
    expect(formatRelativeFr(new Date(NOW.getTime() + H).toISOString(), NOW)).toBe("à l'instant");
  });
});

describe("formatDateFr", () => {
  it("met une date ISO en toutes lettres", () => {
    expect(formatDateFr("2027-01-19")).toBe("19 janvier 2027");
  });
  it("rend la valeur telle quelle quand ce n'est pas une date", () => {
    expect(formatDateFr("n/a")).toBe("n/a");
  });
});

describe("formatDateShortFr", () => {
  it("un seul rendu pour une date seule et un horodatage ISO", () => {
    expect(formatDateShortFr("2026-10-28")).toBe("28 oct. 2026");
    expect(formatDateShortFr("2026-11-19T22:10:00.000Z")).toBe("19 nov. 2026");
    expect(formatDateShortFr("2026-11-01")).toBe("1er nov. 2026");
  });
  it("rend la valeur telle quelle quand ce n'est pas une date", () => {
    expect(formatDateShortFr("n/a")).toBe("n/a");
  });
});
