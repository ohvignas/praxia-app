import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Droits macOS de l'app signée (hardened runtime). La liste est figée : tout ajout
// élargit la surface d'attaque de l'app et doit passer par une revue (audit 15/11, point 10).
function entitlementKeys(file: string): string[] {
  const xml = readFileSync(path.resolve(__dirname, "../build-resources", file), "utf8");
  const withoutComments = xml.replace(/<!--[\s\S]*?-->/g, "");
  return [...withoutComments.matchAll(/<key>([^<]+)<\/key>\s*<true\/>/g)].map((m) => m[1]).sort();
}

const BASE = [
  "com.apple.security.cs.allow-jit",
  "com.apple.security.cs.allow-unsigned-executable-memory",
  "com.apple.security.cs.disable-library-validation",
];

describe("entitlements macOS", () => {
  it("l'app principale n'a que les droits V8 / onnxruntime / addons natifs", () => {
    expect(entitlementKeys("entitlements.mac.plist")).toEqual([...BASE].sort());
  });

  it("les processus enfants ont les mêmes droits plus l'héritage", () => {
    expect(entitlementKeys("entitlements.mac.inherit.plist")).toEqual(
      [...BASE, "com.apple.security.inherit"].sort(),
    );
  });
});
