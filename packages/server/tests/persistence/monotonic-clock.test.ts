import { describe, expect, it } from "vitest";
import { createMonotonicClock } from "../../src/persistence/monotonic-clock.js";

const T0 = Date.parse("2026-11-25T10:00:00.000Z");

describe("createMonotonicClock", () => {
  it("(a) ne recule pas quand l'heure système recule", () => {
    const clock = createMonotonicClock();
    let now = T0;
    const a = clock.nextIso(() => now);
    now = T0 - 5_000;
    const b = clock.nextIso(() => now);
    const c = clock.nextIso(() => now);
    expect([a, b, c]).toEqual(["2026-11-25T10:00:00.000Z", "2026-11-25T10:00:00.001Z", "2026-11-25T10:00:00.002Z"]);
  });

  it("(b) N appels dans la même ms : le dernier vaut exactement now + (N−1) ms", () => {
    const clock = createMonotonicClock();
    const N = 50;
    const out = Array.from({ length: N }, () => clock.nextIso(() => T0));
    expect(new Set(out).size).toBe(N);
    expect(out[N - 1]).toBe(new Date(T0 + N - 1).toISOString());
    expect([...out].sort()).toEqual(out);
  });

  it("(c) suit exactement l'heure système dès qu'elle dépasse le dernier instant émis", () => {
    const clock = createMonotonicClock();
    clock.nextIso(() => T0);
    clock.nextIso(() => T0);
    clock.nextIso(() => T0); // dernier émis : T0 + 2
    expect(clock.nextIso(() => T0 + 2)).toBe(new Date(T0 + 3).toISOString());
    expect(clock.nextIso(() => T0 + 10)).toBe(new Date(T0 + 10).toISOString());
    expect(clock.nextIso(() => T0 + 11)).toBe(new Date(T0 + 11).toISOString());
  });

  it("(d) même format que Date#toISOString()", () => {
    const clock = createMonotonicClock();
    const t = Date.parse("2026-02-03T04:05:06.007Z");
    const iso = clock.nextIso(() => t);
    expect(iso).toBe(new Date(t).toISOString());
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "12" as unknown as number])(
    "now() invalide (%s) : erreur explicite, dernier instant émis inchangé",
    (bad) => {
      const clock = createMonotonicClock();
      clock.nextIso(() => T0);
      expect(() => clock.nextIso(() => bad)).toThrow(/horloge invalide/);
      expect(clock.nextIso(() => T0)).toBe(new Date(T0 + 1).toISOString());
    },
  );

  it("reset() oublie le dernier instant émis ; deux horloges sont indépendantes", () => {
    const clock = createMonotonicClock();
    clock.nextIso(() => T0 + 1_000);
    clock.reset();
    expect(clock.nextIso(() => T0)).toBe(new Date(T0).toISOString());
    expect(createMonotonicClock().nextIso(() => T0 - 1)).toBe(new Date(T0 - 1).toISOString());
  });
});
