import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const packageJson = JSON.parse(
  readFileSync(path.resolve(__dirname, "../package.json"), "utf8"),
) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

describe("backend runtime dependencies", () => {
  it("packages native dependencies externalized from the backend bundle", () => {
    expect(packageJson.dependencies).toHaveProperty("better-sqlite3-multiple-ciphers");
  });

  // Depuis asarUnpack (#376), electron-builder échoue sur tout paquet workspace
  // embarqué (« … must be under packages/desktop/ »). Les @praxia/* sont groupés
  // par esbuild : ils restent en devDependencies.
  it("never ships a workspace package as a runtime dependency", () => {
    const deps = Object.entries(packageJson.dependencies ?? {});
    const workspaceDeps = deps
      .filter(([name, spec]) => name.startsWith("@praxia/") || spec.startsWith("workspace:"))
      .map(([name]) => name);
    expect(workspaceDeps).toEqual([]);
  });

  it("keeps the native modules the workspace packages need at runtime", () => {
    expect(packageJson.dependencies).toHaveProperty("keytar");
    expect(packageJson.dependencies).toHaveProperty("sqlite-vec");
  });
});
