import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { resolveStorageLayout } from "../electron/storage-config";
import { buildUninstallPreview, createUninstallScript } from "../electron/uninstall-plan";

describe("uninstall-plan", () => {
  it("lists only Praxia-managed storage subdirectories and user settings", () => {
    const root = mkdtempSync(path.join(tmpdir(), "praxia-uninstall-data-"));
    const userDataDir = mkdtempSync(path.join(tmpdir(), "praxia-user-data-"));
    const storage = resolveStorageLayout(root);
    mkdirSync(storage.serverStorageDir, { recursive: true });
    mkdirSync(storage.ollamaModelsDir, { recursive: true });
    writeFileSync(path.join(storage.serverStorageDir, "anythingllm.db"), "db");
    writeFileSync(path.join(storage.ollamaModelsDir, "model.bin"), "model");

    const preview = buildUninstallPreview({
      homeDir: tmpdir(),
      storage,
      userDataDir,
      preferencesPath: path.join(root, "com.illith.praxia.plist"),
      webKitDir: path.join(root, "webkit"),
      appBundlePath: path.join(root, "Praxia.app"),
    });

    expect(preview.targets.map((target) => target.id)).toContain("server-storage");
    expect(preview.targets.map((target) => target.id)).toContain("ollama");
    expect(preview.targets.map((target) => target.id)).toContain("user-data");
    expect(preview.targets.find((target) => target.id === "server-storage")?.description).toBe(
      "Base de données locale chiffrée, pièces importées, index et métadonnées de recherche.",
    );
    expect(preview.targets.find((target) => target.id === "storage-root")?.removalMode).toBe("empty-dir-only");
    expect(preview.selectedBytes).toBeGreaterThan(0);
  });

  it("textes à l'écran : jamais l'ancien nom « Alia », tailles au format commun", () => {
    const root = mkdtempSync(path.join(tmpdir(), "praxia-uninstall-names-"));
    const storage = resolveStorageLayout(root);
    const preview = buildUninstallPreview({
      homeDir: tmpdir(),
      storage,
      userDataDir: mkdtempSync(path.join(tmpdir(), "praxia-user-data-")),
      preferencesPath: path.join(root, "com.illith.praxia.plist"),
      webKitDir: path.join(root, "webkit"),
      appBundlePath: path.join(root, "Praxia.app"),
    });
    const texts = preview.targets.flatMap((t) => [t.label, t.description, t.sizeLabel]).join("\n");
    expect(texts).not.toMatch(/Alia/);
    // « affaire », jamais « dossier » pour les affaires du cabinet.
    expect(preview.targets.find((t) => t.id === "server-storage")?.label).toBe("Données des affaires");
    expect(preview.targets.find((t) => t.id === "legal-knowledge")?.description).toBe(
      "Bibliothèque juridique installée sur cet ordinateur pour Praxia (sources signées).",
    );
    expect(preview.selectedSizeLabel).toMatch(/^\d+(,\d)?\u00a0(o|Ko|Mo|Go|To)$/);
  });

  it("refuses unsafe root and home deletion candidates", () => {
    const preview = buildUninstallPreview({
      homeDir: "/Users/cabinet",
      storage: resolveStorageLayout("/Users/cabinet"),
      userDataDir: "/Users/cabinet",
      preferencesPath: "/Users/cabinet/Library/Preferences/com.illith.praxia.plist",
      webKitDir: "/Users/cabinet/Library/WebKit/com.illith.praxia",
      appBundlePath: "/Applications/Praxia.app",
    });

    expect(preview.targets.some((target) => target.path === "/Users/cabinet" && target.selected)).toBe(false);
    expect(preview.warnings.join(" ")).toContain("refusé");
  });

  it("creates a helper script that waits for the app and removes quoted targets", () => {
    const script = createUninstallScript({
      appPid: 12345,
      logPath: "/tmp/praxia uninstall.log",
      targets: [
        {
          id: "user-data",
          label: "Réglages Praxia",
          description: "Configuration locale",
          path: "/tmp/Praxia user's data",
          exists: true,
          bytes: 10,
          sizeLabel: "10 o",
          selected: true,
          optional: false,
          removalMode: "delete",
        },
      ],
      emptyDirs: ["/tmp/Praxia Data"],
    });

    expect(script).toContain("while /bin/kill -0 12345");
    expect(script).toContain("/bin/rm -rf -- '/tmp/Praxia user'\\''s data'");
    expect(script).toContain("/bin/rmdir -- '/tmp/Praxia Data'");
  });
});
