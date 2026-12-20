import { describe, it, expect } from "vitest";
import {
  pickContextLength,
  assessHealth,
  maxSafeContextLength,
  clampContextLength,
  CONTEXT_FLOOR,
  CONTEXT_ABSOLUTE_MAX,
  type MemorySnapshot,
  type ModelFootprint,
} from "../electron/performance-advisor";
const GIB = 1024 ** 3;
const qwen4b: ModelFootprint = { id: "qwen3.5:4b", weightBytes: 3.4 * GIB };
function snap(totalGiB: number, freeGiB: number, swapUsedGiB = 0, swapTotalGiB = 0): MemorySnapshot {
  return { totalBytes: totalGiB*GIB, freeBytes: freeGiB*GIB, swapUsedBytes: swapUsedGiB*GIB, swapTotalBytes: swapTotalGiB*GIB };
}
describe("pickContextLength (table par RAM totale)", () => {
  it("8 Go → 8192", () => expect(pickContextLength(snap(8,1))).toBe(8192));
  it("16 Go → 16384", () => expect(pickContextLength(snap(16,8))).toBe(16384));
  it("32 Go → 32768", () => expect(pickContextLength(snap(32,20))).toBe(32768));
  it("48 Go → 65536", () => expect(pickContextLength(snap(48,30))).toBe(65536));
  it("palier valide", () => expect([4096,8192,16384,32768]).toContain(pickContextLength(snap(24,12))));
});
describe("maxSafeContextLength (plafond sûr du curseur, un cran au-dessus de la reco)", () => {
  it("toujours ≥ pickContextLength (le curseur a de la marge)", () => {
    for (const ram of [8, 16, 32, 48, 64]) {
      expect(maxSafeContextLength(snap(ram, ram / 2))).toBeGreaterThanOrEqual(pickContextLength(snap(ram, ram / 2)));
    }
  });
  it("paliers RAM", () => {
    expect(maxSafeContextLength(snap(8, 1))).toBe(16384);
    expect(maxSafeContextLength(snap(16, 8))).toBe(32768);
    expect(maxSafeContextLength(snap(32, 16))).toBe(65536);
    expect(maxSafeContextLength(snap(64, 32))).toBe(131072);
  });
  it("reste ≤ plafond absolu", () => {
    expect(maxSafeContextLength(snap(128, 64))).toBeLessThanOrEqual(CONTEXT_ABSOLUTE_MAX);
  });
});

describe("clampContextLength (borne + entier)", () => {
  it("borne haute et basse", () => {
    expect(clampContextLength(999, CONTEXT_FLOOR, 32768)).toBe(CONTEXT_FLOOR);
    expect(clampContextLength(999999, CONTEXT_FLOOR, 32768)).toBe(32768);
    expect(clampContextLength(16384, CONTEXT_FLOOR, 32768)).toBe(16384);
  });
  it("arrondit + tolère NaN/Infinity (→ floor)", () => {
    expect(clampContextLength(8192.7, CONTEXT_FLOOR, 32768)).toBe(8193);
    // Entrée non finie (NaN/Infinity) = valeur garbage → on retombe sur le plancher (le plus sûr).
    expect(clampContextLength(Number.NaN, CONTEXT_FLOOR, 32768)).toBe(CONTEXT_FLOOR);
    expect(clampContextLength(Number.POSITIVE_INFINITY, CONTEXT_FLOOR, 32768)).toBe(CONTEXT_FLOOR);
  });
});

describe("assessHealth", () => {
  it("RAM libre + pas de swap → optimal, aucun conseil", () => { const s=assessHealth(snap(32,16,0,8),qwen4b); expect(s.level).toBe("optimal"); expect(s.advices).toEqual([]); });
  it("swap massif → bride + conseils dont « léger »", () => { const s=assessHealth(snap(16,0.5,5,8),qwen4b); expect(s.level).toBe("bride"); expect(s.advices.length).toBeGreaterThan(0); expect(s.advices.some(a=>/léger/i.test(a))).toBe(true); });
  it("marge faible → tendu", () => expect(assessHealth(snap(16,2.2,1.5,8),qwen4b).level).toBe("tendu"));
  it("otherAppsBytes jamais négatif", () => expect(assessHealth(snap(16,1,4,8),qwen4b).otherAppsBytes).toBeGreaterThanOrEqual(0));
});

describe("assessHealth — pression macOS autoritaire (corrige le « toujours bridé »)", () => {
  // Cas réel de la machine de l'user : RAM libre ~0 + swap 9 Go (collant), MAIS
  // l'OS dit pression=1 → doit être OPTIMAL, pas bridé.
  function macSnap(pressureLevel: number): MemorySnapshot {
    return { totalBytes: 16*GIB, freeBytes: 0.08*GIB, swapUsedBytes: 9*GIB, swapTotalBytes: 10*GIB, pressureLevel };
  }
  it("pression 1 → optimal MÊME avec free≈0 et swap massif", () => {
    const s = assessHealth(macSnap(1), qwen4b);
    expect(s.level).toBe("optimal");
    expect(s.advices).toEqual([]);
  });
  it("pression 2 → tendu", () => expect(assessHealth(macSnap(2), qwen4b).level).toBe("tendu"));
  it("pression 4 → bridé", () => expect(assessHealth(macSnap(4), qwen4b).level).toBe("bride"));
  it("sans pressureLevel (Linux/Win) → garde l'heuristique free/swap", () => {
    expect(assessHealth(snap(16,0.5,5,8), qwen4b).level).toBe("bride");
  });
});
