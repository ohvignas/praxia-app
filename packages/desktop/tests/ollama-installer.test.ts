// Tests pour ollama-installer — résolution du chemin du binaire.
// Priorité : bundled (resources/ollama/{platform}/) → throw.
import { mkdtempSync, writeFileSync, chmodSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { OllamaBinaryMissingError, resolveOllamaBinary } from "../electron/ollama-installer";

function makeFakeResources(platformDir: string, exeName: string): string {
  const root = mkdtempSync(path.join(tmpdir(), "praxia-ollama-"));
  const dir = path.join(root, "ollama", platformDir);
  mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, exeName);
  writeFileSync(bin, "#!/bin/sh\nexit 0\n");
  chmodSync(bin, 0o755);
  return root;
}

describe("resolveOllamaBinary", () => {
  it("retourne le binaire bundled darwin-arm64 si présent", () => {
    const resources = makeFakeResources("darwin-arm64", "ollama");
    const found = resolveOllamaBinary({
      platform: "darwin",
      arch: "arm64",
      resourcesPath: resources,
      whichLookup: () => null,
    });
    expect(found).toBe(path.join(resources, "ollama", "darwin-arm64", "ollama"));
  });

  it("retourne le binaire bundled win32-x64 (ollama.exe) si présent", () => {
    const resources = makeFakeResources("win32-x64", "ollama.exe");
    const found = resolveOllamaBinary({
      platform: "win32",
      arch: "x64",
      resourcesPath: resources,
      whichLookup: () => null,
    });
    expect(found).toBe(path.join(resources, "ollama", "win32-x64", "ollama.exe"));
  });

  it("ne masque pas un bundle absent avec un binaire système", () => {
    expect(() =>
      resolveOllamaBinary({
        platform: "linux",
        arch: "x64",
        resourcesPath: "/tmp/does-not-exist-praxia",
        whichLookup: () => "/usr/local/bin/ollama",
      }),
    ).toThrow(OllamaBinaryMissingError);
  });

  it("throw OllamaBinaryMissingError si rien trouvé", () => {
    expect(() =>
      resolveOllamaBinary({
        platform: "linux",
        arch: "x64",
        resourcesPath: "/tmp/does-not-exist-praxia",
        whichLookup: () => null,
      }),
    ).toThrow(OllamaBinaryMissingError);
  });

  it("OllamaBinaryMissingError contient des infos exploitables", () => {
    try {
      resolveOllamaBinary({
        platform: "linux",
        arch: "x64",
        resourcesPath: "/tmp/does-not-exist-praxia",
        whichLookup: () => null,
      });
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(OllamaBinaryMissingError);
      const err = e as OllamaBinaryMissingError;
      expect(err.platformKey).toBe("linux-x64");
      expect(err.searchedPaths.length).toBeGreaterThan(0);
    }
  });

  it("rejette les combinaisons platform/arch non supportées", () => {
    expect(() =>
      resolveOllamaBinary({
        platform: "freebsd" as NodeJS.Platform,
        arch: "x64",
        resourcesPath: "/tmp",
        whichLookup: () => null,
      }),
    ).toThrow(OllamaBinaryMissingError);
  });
});
