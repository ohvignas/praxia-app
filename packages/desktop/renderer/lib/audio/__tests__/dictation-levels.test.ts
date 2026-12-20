import { describe, it, expect } from "vitest";
import { DICTATION_BAR_COUNT, levelsFromAnalyser } from "@/lib/audio/dictation-levels";

describe("levelsFromAnalyser", () => {
  it("renvoie le nombre de barres demandé", () => {
    const data = new Uint8Array(128).fill(128);
    const analyser = {
      frequencyBinCount: data.length,
      getByteFrequencyData: (out: Uint8Array) => {
        out.set(data);
      },
    } as AnalyserNode;
    expect(levelsFromAnalyser(analyser, DICTATION_BAR_COUNT)).toHaveLength(DICTATION_BAR_COUNT);
  });

  it("reste entre 0 et 1", () => {
    const data = new Uint8Array(256).fill(255);
    const analyser = {
      frequencyBinCount: data.length,
      getByteFrequencyData: (out: Uint8Array) => {
        out.set(data);
      },
    } as AnalyserNode;
    for (const level of levelsFromAnalyser(analyser)) {
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
    }
  });
});
