import { describe, expect, it } from "vitest";
import {
  billableAmountCents,
  billableMinutes,
  formatDuration,
  formatEuros,
  formatMinutesAsHhmm,
  parseDuration,
  parseEurosToCents,
  parsePercent,
  totalMinutes,
} from "../fees";

const plain = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");
const e = (minutes: number, billable = true) => ({ minutes, billable });

describe("durées", () => {
  it("parseDuration : h:mm ou minutes seules", () => {
    expect(parseDuration("1:30")).toBe(90);
    expect(parseDuration("0:45")).toBe(45);
    expect(parseDuration(" 90 ")).toBe(90);
    expect(parseDuration("24:00")).toBe(1440);
    expect(parseDuration("1440")).toBe(1440);
    expect(parseDuration("1")).toBe(1);
  });
  it("parseDuration : invalide, nul ou hors 1..1440 → null", () => {
    for (const bad of ["", "abc", "0", "0:00", "1:75", "1:5", "-5", "1,5", "1:30:10", "25:00", "1441", "1h30", "1.5"]) {
      expect(parseDuration(bad), bad).toBeNull();
    }
  });
  it("formatMinutesAsHhmm", () => {
    expect(formatMinutesAsHhmm(90)).toBe("1:30");
    expect(formatMinutesAsHhmm(5)).toBe("0:05");
    expect(formatMinutesAsHhmm(780)).toBe("13:00");
  });
  it("formatDuration : « 1 h 30 », « 45 min », « 2 h »", () => {
    expect(formatDuration(90)).toBe("1 h 30");
    expect(formatDuration(65)).toBe("1 h 05");
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(120)).toBe("2 h");
    expect(formatDuration(0)).toBe("0 min");
  });
});

describe("totaux", () => {
  it("totalMinutes : toutes les saisies (30 + 45 + 15 = 1 h 30) ; billableMinutes : les facturables", () => {
    const entries = [e(30), e(45), e(15, false)];
    expect(totalMinutes(entries)).toBe(90);
    expect(formatDuration(totalMinutes(entries))).toBe("1 h 30");
    expect(billableMinutes(entries)).toBe(75);
  });
  it("billableAmountCents : minutes facturables × taux / 60, pour horaire et mixte avec un taux", () => {
    const entries = [e(30), e(45), e(15)];
    expect(billableAmountCents(entries, { mode: "horaire", hourly_rate_cents: 90000 })).toBe(135000);
    expect(billableAmountCents(entries, { mode: "mixte", hourly_rate_cents: 90000 })).toBe(135000);
    expect(billableAmountCents([e(30), e(45), e(15, false)], { mode: "horaire", hourly_rate_cents: 90000 })).toBe(112500);
    expect(billableAmountCents([e(1)], { mode: "horaire", hourly_rate_cents: 10001 })).toBe(167); // arrondi au centime
  });
  it("billableAmountCents : null hors horaire/mixte, sans taux ou sans convention", () => {
    const entries = [e(60)];
    expect(billableAmountCents(entries, { mode: "forfait", hourly_rate_cents: 90000 })).toBeNull();
    expect(billableAmountCents(entries, { mode: "resultat", hourly_rate_cents: null })).toBeNull();
    expect(billableAmountCents(entries, { mode: "horaire", hourly_rate_cents: null })).toBeNull();
    expect(billableAmountCents(entries, null)).toBeNull();
  });
});

describe("montants", () => {
  it("parseEurosToCents : virgule française, espaces, point accepté", () => {
    expect(parseEurosToCents("150")).toBe(15000);
    expect(parseEurosToCents("150,5")).toBe(15050);
    expect(parseEurosToCents("1 350,00")).toBe(135000);
    expect(parseEurosToCents("1\u202f350,25")).toBe(135025);
    expect(parseEurosToCents("12.34")).toBe(1234);
    expect(parseEurosToCents("0")).toBe(0);
    expect(parseEurosToCents("1000000")).toBe(100_000_000);
  });
  it("parseEurosToCents : invalide, négatif, trop de décimales ou au-delà du plafond → NaN", () => {
    for (const bad of ["abc", "-5", "1,234", "1,2,3", "1000000,01", "€", "1 e3"]) {
      expect(parseEurosToCents(bad), bad).toBeNaN();
    }
  });
  it("parsePercent : 0..100, virgule acceptée, sinon NaN", () => {
    expect(parsePercent("20")).toBe(20);
    expect(parsePercent("5,5")).toBe(5.5);
    expect(parsePercent("0")).toBe(0);
    expect(parsePercent("100")).toBe(100);
    for (const bad of ["abc", "-1", "100,1", "101", "1,2,3"]) expect(parsePercent(bad), bad).toBeNaN();
  });
  it("formatEuros : fr-FR, deux décimales", () => {
    expect(plain(formatEuros(135000))).toBe("1 350,00 €");
    expect(plain(formatEuros(15050))).toBe("150,50 €");
  });
});
