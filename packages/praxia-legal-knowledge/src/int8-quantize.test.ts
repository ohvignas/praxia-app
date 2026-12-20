import { describe, expect, it } from "vitest";

import {
  INT8_SCALE,
  dequantizeInt8,
  quantizeInt8,
  quantizeInt8ToBuffer,
} from "./int8-quantize.js";

describe("int8 quantize", () => {
  it("INT8_SCALE = 127", () => {
    expect(INT8_SCALE).toBe(127);
  });

  it("quantize mappe [-1,1] vers [-127,127]", () => {
    const q = quantizeInt8([-1, 0, 1, 0.5, -0.5]);
    expect(Array.from(q)).toEqual([-127, 0, 127, 64, -64]);
  });

  it("clamp les valeurs hors [-1,1]", () => {
    const q = quantizeInt8([2, -2, 1.5]);
    expect(Array.from(q)).toEqual([127, -127, 127]);
  });

  it("round-trip : erreur absolue bornée par 1/127", () => {
    const vec = Array.from({ length: 1024 }, (_, i) => Math.sin(i) * 0.9);
    const back = dequantizeInt8(quantizeInt8(vec));
    expect(back.length).toBe(1024);
    for (let i = 0; i < vec.length; i += 1) {
      expect(Math.abs(back[i]! - vec[i]!)).toBeLessThanOrEqual(1 / INT8_SCALE + 1e-9);
    }
  });

  it("quantizeInt8ToBuffer produit un BLOB de N octets signés relisible", () => {
    const vec = [-1, 0, 1, 0.5];
    const buf = quantizeInt8ToBuffer(vec);
    expect(buf).toBeInstanceOf(Buffer);
    expect(buf.length).toBe(4);
    expect(Array.from(dequantizeInt8(buf).map((x) => Math.round(x * INT8_SCALE)))).toEqual([
      -127, 0, 127, 64,
    ]);
  });

  it("dequantize accepte un Buffer ET un Int8Array (même résultat)", () => {
    const vec = [0.25, -0.75, 1];
    const fromArr = dequantizeInt8(quantizeInt8(vec));
    const fromBuf = dequantizeInt8(quantizeInt8ToBuffer(vec));
    expect(Array.from(fromBuf)).toEqual(Array.from(fromArr));
  });
});
