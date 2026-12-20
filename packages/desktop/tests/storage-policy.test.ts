import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { formatBytes } from "../electron/format-units";
import { defaultPraxiaDataRoot, validateStorageLocation } from "../electron/storage-policy";

describe("storage-policy", () => {
  it("crée le dossier de stockage AnythingLLM sous le userData Praxia", () => {
    const root = defaultPraxiaDataRoot("/Users/exemple/Library/Application Support/@praxia");
    expect(root).toBe("/Users/exemple/Library/Application Support/@praxia/anythingllm");
  });

  it("valide un dossier local writable", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "praxia-storage-"));
    const result = validateStorageLocation(dir);
    expect(result.ok).toBe(true);
    expect(result.path).toBe(realpathSync(dir));
  });

  it("signale les dossiers synchronisés cloud comme non conformes par défaut", () => {
    const result = validateStorageLocation("/Users/exemple/Library/Mobile Documents/com~apple~CloudDocs/Praxia");
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("cloud");
  });

  it("refuse un emplacement qui n'a pas assez d'espace libre pour l'installation complète", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "praxia-storage-"));
    const result = validateStorageLocation(dir, {
      minFreeBytes: 10 * 1024 ** 3,
      statfs: () => ({ bavail: 4, bsize: 1024 ** 3 }),
    });

    expect(result.ok).toBe(false);
    expect(result.reason).toContain("Espace disque insuffisant");
    expect(result.reason).toContain("10\u00a0Go");
  });

  it("refuse les emplacements de stockage qui sont des liens symboliques", () => {
    const result = validateStorageLocation("/tmp/praxia-symlink", {
      accessSync: () => undefined,
      lstatSync: () => ({ isSymbolicLink: () => true, isDirectory: () => true }) as never,
      mkdirSync: () => undefined,
      statfs: () => ({ bavail: 1000, bsize: 1024 }),
    });

    expect(result.ok).toBe(false);
    expect(result.reason).toContain("lien symbolique");
  });

  describe("codes de refus typés (affichés en clair par l'accueil)", () => {
    it("cloud-synced : iCloud Drive, Dropbox, OneDrive, Google Drive et CloudStorage", () => {
      for (const p of [
        "/Users/a/Library/Mobile Documents/com~apple~CloudDocs/Praxia",
        "/Users/a/Dropbox/Praxia",
        "/Users/a/OneDrive/Praxia",
        "/Users/a/Google Drive/Praxia",
        "/Users/a/Library/CloudStorage/GoogleDrive-a@b.fr/Praxia",
      ]) {
        expect(validateStorageLocation(p).code).toBe("cloud-synced");
      }
    });

    it("insufficient-space : octets disponibles et requis transmis", () => {
      const dir = mkdtempSync(path.join(tmpdir(), "praxia-storage-"));
      const result = validateStorageLocation(dir, {
        minFreeBytes: 10 * 1024 ** 3,
        statfs: () => ({ bavail: 4, bsize: 1024 ** 3 }),
      });
      expect(result).toMatchObject({
        ok: false,
        code: "insufficient-space",
        availableBytes: 4 * 1024 ** 3,
        requiredBytes: 10 * 1024 ** 3,
      });
    });

    it("symlink : le dossier est un lien symbolique", () => {
      const result = validateStorageLocation("/tmp/praxia-symlink", {
        accessSync: () => undefined,
        lstatSync: () => ({ isSymbolicLink: () => true, isDirectory: () => true }) as never,
        mkdirSync: () => undefined,
      });
      expect(result.code).toBe("symlink");
    });

    it("not-writable : lecture ou écriture refusée", () => {
      const result = validateStorageLocation("/tmp/praxia-ro", {
        accessSync: () => {
          throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
        },
        lstatSync: () => ({ isSymbolicLink: () => false }) as never,
        mkdirSync: () => undefined,
        realpathSync: ((p: string) => p) as never,
      });
      expect(result).toMatchObject({ ok: false, code: "not-writable" });
    });

    it("missing : dossier disparu entre la boîte et la validation", () => {
      const result = validateStorageLocation("/tmp/praxia-gone", {
        accessSync: () => undefined,
        lstatSync: () => ({ isSymbolicLink: () => false }) as never,
        mkdirSync: () => undefined,
        realpathSync: (() => {
          throw Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" });
        }) as never,
      });
      expect(result).toMatchObject({ ok: false, code: "missing" });
    });

    it("dossier accepté : aucun code", () => {
      const dir = mkdtempSync(path.join(tmpdir(), "praxia-storage-"));
      expect(validateStorageLocation(dir).code).toBeUndefined();
    });
  });

  it("formate les tailles d'installation avec le format commun (virgule, espace insécable)", () => {
    expect(formatBytes(6 * 1024 ** 3)).toBe("6\u00a0Go");
  });
});
