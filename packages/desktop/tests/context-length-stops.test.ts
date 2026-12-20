import { describe, it, expect } from "vitest";
import { contextLengthStops, nearestStop, formatCtxK } from "../renderer/lib/context-length-stops";

describe("contextLengthStops", () => {
  it("crans dans [floor, maxSafe] (16 Go : 4k→32k)", () => {
    expect(contextLengthStops(4096, 32768)).toEqual([4096, 8192, 16384, 32768]);
  });
  it("débloqué : jusqu'au plafond absolu", () => {
    expect(contextLengthStops(4096, 262144)).toEqual([4096, 8192, 16384, 32768, 65536, 131072, 262144]);
  });
  it("ajoute le plafond exact s'il n'est pas un cran rond", () => {
    expect(contextLengthStops(4096, 200000)).toContain(200000);
    expect(contextLengthStops(4096, 200000).at(-1)).toBe(200000);
  });
  it("toujours au moins un cran", () => {
    expect(contextLengthStops(5000, 6000).length).toBeGreaterThanOrEqual(1);
  });
});

describe("nearestStop", () => {
  it("snap au cran le plus proche", () => {
    const stops = [4096, 8192, 16384, 32768];
    expect(nearestStop(9000, stops)).toBe(8192);
    expect(nearestStop(15000, stops)).toBe(16384);
    expect(nearestStop(100, stops)).toBe(4096);
  });
});

describe("formatCtxK", () => {
  it("base 1024", () => {
    expect(formatCtxK(8192)).toBe("8k");
    expect(formatCtxK(16384)).toBe("16k");
    expect(formatCtxK(32768)).toBe("32k");
    expect(formatCtxK(262144)).toBe("256k");
  });
});
