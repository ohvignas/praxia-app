import { describe, expect, it } from "vitest";

import { formatBytes, formatPercent } from "../electron/format-units";

// Un seul format partout (processus principal et écrans) : virgule décimale, espace insécable avant l'unité.
const NBSP = " ";

describe("formatBytes", () => {
  it.each([
    [0, `0${NBSP}o`],
    [512, `512${NBSP}o`],
    [1536, `1,5${NBSP}Ko`],
    [1_258_291, `1,2${NBSP}Mo`],
    [1.8 * 1024 ** 3, `1,8${NBSP}Go`],
    [10 * 1024 ** 3, `10${NBSP}Go`],
    [2048 * 1024 ** 3, `2${NBSP}To`],
  ])("%d → %s", (bytes, label) => {
    expect(formatBytes(bytes)).toBe(label);
  });

  it("valeur négative ou non finie : « 0 o », jamais NaN", () => {
    expect(formatBytes(-5)).toBe(`0${NBSP}o`);
    expect(formatBytes(Number.NaN)).toBe(`0${NBSP}o`);
  });
});

describe("formatPercent", () => {
  it.each([
    [0, `0${NBSP}%`],
    [42.4, `42${NBSP}%`],
    [99.6, `100${NBSP}%`],
  ])("%d → %s", (value, label) => {
    expect(formatPercent(value)).toBe(label);
  });

  it("une décimale sur demande, à la virgule", () => {
    expect(formatPercent(7.25, 1)).toBe(`7,3${NBSP}%`);
  });

  it("borné à [0, 100] ; NaN → 0 %", () => {
    expect(formatPercent(-3)).toBe(`0${NBSP}%`);
    expect(formatPercent(130)).toBe(`100${NBSP}%`);
    expect(formatPercent(Number.NaN)).toBe(`0${NBSP}%`);
  });
});

describe("formatPercent au-delà de 100 (zoom)", () => {
  it("borne haute réglable : 150 % pour un zoom", async () => {
    const { formatPercent } = await import("../electron/format-units");
    expect(formatPercent(150, 0, Infinity)).toBe("150 %");
    expect(formatPercent(150)).toBe("100 %");
  });
});

describe("formatBytes : arrondi dirigé (espace requis / espace libre)", () => {
  it("requis arrondi au-dessus, libre au-dessous : jamais « 12 Go requis, 12 Go libres » quand il manque de la place", async () => {
    const { formatBytes } = await import("../electron/format-units");
    const GIB = 1024 ** 3;
    expect(formatBytes(12.01 * GIB, { round: "up" })).toBe("12,1 Go");
    expect(formatBytes(12.04 * GIB, { round: "down" })).toBe("12 Go");
    expect(formatBytes(12 * GIB, { round: "up" })).toBe("12 Go");
    expect(formatBytes(1023.99 * 1024 ** 2, { round: "up" })).toBe("1 Go");
    expect(formatBytes(1023.99 * 1024 ** 2, { round: "down" })).toBe("1023,9 Mo");
  });
});
