import { describe, expect, it } from "vitest";
import { addDays, daysUntil, monthStartLocal, overdueLabel, parseLocalDay, relativeDayLabel, todayLocal } from "../local-day";

// 23 h 30 le 14 novembre 2026, heure locale : la date UTC peut déjà être le 15.
const LATE = new Date(2026, 10, 14, 23, 30);

describe("local-day", () => {
  it("todayLocal : jour calendaire local, même à 23 h 30", () => {
    expect(todayLocal(LATE)).toBe("2026-11-14");
    expect(todayLocal(new Date(2026, 0, 5, 0, 5))).toBe("2026-01-05");
  });

  it("daysUntil : différence en jours calendaires locaux, à 23 h 30 la veille « demain » reste 1", () => {
    expect(daysUntil("2026-11-15", LATE)).toBe(1);
    expect(daysUntil("2026-11-14", LATE)).toBe(0);
    expect(daysUntil("2026-11-21", LATE)).toBe(7);
    expect(daysUntil("2026-11-13", LATE)).toBe(-1);
  });

  it("daysUntil : insensible au changement d'heure (passage à l'heure d'hiver)", () => {
    expect(daysUntil("2026-10-26", new Date(2026, 9, 24, 12, 0))).toBe(2);
    expect(daysUntil("2027-03-29", new Date(2027, 2, 27, 12, 0))).toBe(2);
  });

  it("addDays : ajoute des jours calendaires, change de mois et d'année", () => {
    expect(addDays("2026-11-14", 7)).toBe("2026-11-21");
    expect(addDays("2026-12-30", 5)).toBe("2027-01-04");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("parseLocalDay : date locale à minuit (pas de décalage UTC)", () => {
    const d = parseLocalDay("2026-11-15");
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 10, 15, 0]);
  });

  it("monthStartLocal : 1er jour du mois local, même à 23 h 30 le dernier jour", () => {
    expect(monthStartLocal(LATE)).toBe("2026-11-01");
    expect(monthStartLocal(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-01");
    expect(monthStartLocal(new Date(2027, 0, 1, 0, 0))).toBe("2027-01-01");
  });

  it("relativeDayLabel : « Aujourd'hui », « Demain », puis « dans n jours » (plus de « J-n ») ; null si passée", () => {
    expect(relativeDayLabel("2026-11-14", LATE)).toBe("Aujourd'hui");
    expect(relativeDayLabel("2026-11-15", LATE)).toBe("Demain");
    expect(relativeDayLabel("2026-11-19", LATE)).toBe("dans 5 jours");
    expect(relativeDayLabel("2026-11-13", LATE)).toBeNull();
  });

  it("overdueLabel : « En retard depuis hier », « En retard de n jours » ; null si pas encore passée", () => {
    expect(overdueLabel("2026-11-13", LATE)).toBe("En retard depuis hier");
    expect(overdueLabel("2026-11-11", LATE)).toBe("En retard de 3 jours");
    expect(overdueLabel("2026-11-14", LATE)).toBeNull();
    expect(overdueLabel("2026-11-20", LATE)).toBeNull();
  });
});
