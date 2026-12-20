import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { readContextLengthOverride, saveContextLengthOverride } from "../electron/context-length-settings";

describe("context-length-settings", () => {
  it("null quand aucun override", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-ctx-"));
    expect(readContextLengthOverride(dir)).toBeNull();
  });

  it("persiste puis relit (round-trip, arrondi)", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-ctx-"));
    saveContextLengthOverride(dir, 32768);
    expect(readContextLengthOverride(dir)).toBe(32768);
    saveContextLengthOverride(dir, 16384.4);
    expect(readContextLengthOverride(dir)).toBe(16384);
  });

  it("valeur non numérique / ≤ 0 → null", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-ctx-"));
    writeFileSync(join(dir, "context-length.json"), JSON.stringify({ contextLength: "x" }), "utf8");
    expect(readContextLengthOverride(dir)).toBeNull();
    writeFileSync(join(dir, "context-length.json"), JSON.stringify({ contextLength: 0 }), "utf8");
    expect(readContextLengthOverride(dir)).toBeNull();
  });

  it("fichier corrompu → null (jamais de throw au boot)", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-ctx-"));
    writeFileSync(join(dir, "context-length.json"), "{pas json", "utf8");
    expect(readContextLengthOverride(dir)).toBeNull();
  });
});
