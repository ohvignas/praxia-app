import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import path from "node:path";

import { analyzeStorageHealth, assertPathWithinHome, checkStorageHealthPath } from "../electron/storage-health";

const GB = 1024 ** 3;

describe("assertPathWithinHome (garde-fou anti-traversée IPC)", () => {
  const HOME = "/Users/x";

  it("accepte un chemin absolu dans le home et renvoie le chemin résolu", () => {
    expect(assertPathWithinHome("/Users/x/Praxia", HOME)).toBe("/Users/x/Praxia");
    expect(assertPathWithinHome(HOME, HOME)).toBe(HOME);
  });

  it("rejette un chemin hors du dossier personnel", () => {
    expect(() => assertPathWithinHome("/etc/passwd", HOME)).toThrow(/non autorisé/);
    expect(() => assertPathWithinHome("/Users/y/Praxia", HOME)).toThrow(/non autorisé/);
  });

  it("rejette la traversée par .. et les chemins relatifs", () => {
    expect(() => assertPathWithinHome("/Users/x/../y/secret", HOME)).toThrow(/non autorisé/);
    expect(() => assertPathWithinHome("Praxia", HOME)).toThrow(/non autorisé/);
  });

  it("rejette un préfixe trompeur (/Users/xyz n'est pas dans /Users/x)", () => {
    expect(() => assertPathWithinHome("/Users/xyz/Praxia", HOME)).toThrow(/non autorisé/);
  });
});

describe("analyzeStorageHealth (fonction pure, injectable)", () => {
  it("plus de besoin fixe : l'espace est mesuré, le blocage est décidé par le calcul partagé (storage-requirement)", () => {
    const h = analyzeStorageHealth({
      path: "/Users/x/Praxia",
      freeBytes: 3 * GB,
      fileVaultOn: true,
      realPath: "/Users/x/Praxia",
    });
    expect(h.freeBytes).toBe(3 * GB);
    expect(h).not.toHaveProperty("blocked");
    expect(h).not.toHaveProperty("requiredBytes");
    expect(h.warnings).toEqual([]);
  });

  it("transmet l'espace libre du dossier personnel et s'il est sur le même disque", () => {
    const h = analyzeStorageHealth({
      path: "/Volumes/SSD/P",
      freeBytes: 500 * GB,
      fileVaultOn: true,
      realPath: "/Volumes/SSD/P",
      homeFreeBytes: 20 * GB,
      sameVolumeAsHome: false,
    });
    expect(h.homeFreeBytes).toBe(20 * GB);
    expect(h.sameVolumeAsHome).toBe(false);
    // Non mesuré : null, jamais un chiffre inventé.
    const unknown = analyzeStorageHealth({ path: "/Users/x/P", freeBytes: GB, fileVaultOn: true, realPath: "/Users/x/P" });
    expect(unknown.homeFreeBytes).toBeNull();
    expect(unknown.sameVolumeAsHome).toBeNull();
  });

  it("warning cloud-sync pour iCloud Drive / Dropbox / Google Drive / OneDrive / CloudStorage", () => {
    for (const p of [
      "/Users/x/Library/Mobile Documents/com~apple~CloudDocs/Praxia",
      "/Users/x/Dropbox/Praxia",
      "/Users/x/Library/CloudStorage/GoogleDrive-x/Praxia",
      "/Users/x/OneDrive/Praxia",
    ]) {
      const h = analyzeStorageHealth({ path: p, freeBytes: 500 * GB, fileVaultOn: true, realPath: p });
      expect(h.warnings.map((w) => w.kind)).toContain("cloud-sync");
    }
  });

  it("warning cloud-sync quand seul le realpath (symlink) pointe vers le cloud", () => {
    const h = analyzeStorageHealth({
      path: "/Users/x/Praxia",
      freeBytes: 500 * GB,
      fileVaultOn: true,
      realPath: "/Users/x/Dropbox/Praxia",
    });
    expect(h.warnings.map((w) => w.kind)).toContain("cloud-sync");
  });

  it("warning filevault-off quand FileVault désactivé", () => {
    const h = analyzeStorageHealth({
      path: "/Users/x/P",
      freeBytes: 500 * GB,
      fileVaultOn: false,
      realPath: "/Users/x/P",
    });
    expect(h.warnings.map((w) => w.kind)).toContain("filevault-off");
  });

  it("warning external-volume pour /Volumes/...", () => {
    const h = analyzeStorageHealth({
      path: "/Volumes/SSD/P",
      freeBytes: 500 * GB,
      fileVaultOn: true,
      realPath: "/Volumes/SSD/P",
    });
    expect(h.warnings.map((w) => w.kind)).toContain("external-volume");
  });

  it("fileVaultOn=null (check indisponible) → AUCUN warning filevault (fail-open)", () => {
    const h = analyzeStorageHealth({
      path: "/Users/x/P",
      freeBytes: 500 * GB,
      fileVaultOn: null,
      realPath: "/Users/x/P",
    });
    expect(h.warnings.map((w) => w.kind)).not.toContain("filevault-off");
  });
});

describe("praxia:storage-health hors du dossier personnel : code typé, jamais une phrase (spec #643 §3.3, §5)", () => {
  const HOME = "/Users/x";
  it("chemin hors du dossier personnel ou relatif → { ok: false, code: \"outside-home\" }", () => {
    expect(checkStorageHealthPath("/etc/passwd", HOME)).toEqual({ ok: false, code: "outside-home" });
    expect(checkStorageHealthPath("/Users/x/../y", HOME)).toEqual({ ok: false, code: "outside-home" });
    expect(checkStorageHealthPath("Praxia", HOME)).toEqual({ ok: false, code: "outside-home" });
  });
  it("chemin dans le dossier personnel → chemin résolu", () => {
    expect(checkStorageHealthPath("/Users/x/Praxia", HOME)).toEqual({ ok: true, path: "/Users/x/Praxia" });
  });
  it("main.ts renvoie le code au lieu de lever une phrase", () => {
    const main = readFileSync(path.resolve(__dirname, "../electron/main.ts"), "utf8");
    const handler = main.slice(main.indexOf('secureIpc.handle("praxia:storage-health"'), main.indexOf('secureIpc.handle("praxia:account-identity"'));
    expect(handler).toContain("checkStorageHealthPath(");
    expect(handler).not.toContain("throw new Error");
  });
});
