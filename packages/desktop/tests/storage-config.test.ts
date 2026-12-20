import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  loadStorageConfig,
  prepareStorageLayout,
  resolveStorageLayout,
  saveStorageConfig,
} from "../electron/storage-config";

describe("storage-config", () => {
  it("crée une topologie serveur/collector dans le dossier choisi", () => {
    const root = mkdtempSync(path.join(tmpdir(), "praxia-data-root-"));
    const layout = resolveStorageLayout(root);

    expect(layout.dataRoot).toBe(path.resolve(root));
    expect(layout.serverStorageDir).toBe(path.join(path.resolve(root), "server", "storage"));
    expect(layout.anythingLlmDatabasePath).toBe(path.join(layout.serverStorageDir, "anythingllm.db"));
    expect(layout.collectorHotdir).toBe(path.join(path.resolve(root), "collector", "hotdir"));
    expect(layout.ollamaHomeDir).toBe(path.join(path.resolve(root), "ollama", "home"));
    expect(layout.ollamaModelsDir).toBe(path.join(path.resolve(root), "ollama", "models"));
  });

  it("prépare les dossiers nécessaires au RAG local", () => {
    const root = mkdtempSync(path.join(tmpdir(), "praxia-rag-layout-"));
    const layout = prepareStorageLayout(root);

    expect(loadStorageConfig(root)).toBeNull();
    expect(layout.serverStorageDir).toContain(path.join("server", "storage"));
    expect(existsSync(path.join(layout.serverStorageDir, "tmp"))).toBe(true);
    expect(layout.collectorHotdir).toContain(path.join("collector", "hotdir"));
    expect(existsSync(layout.collectorHotdir)).toBe(true);
    expect(existsSync(layout.ollamaHomeDir)).toBe(true);
    expect(existsSync(layout.ollamaModelsDir)).toBe(true);
  });

  it("sauve et recharge le dossier choisi sans inventer de stockage par défaut", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-config-"));
    const dataRoot = mkdtempSync(path.join(tmpdir(), "praxia-data-"));

    const saved = saveStorageConfig(configDir, dataRoot);
    const loaded = loadStorageConfig(configDir);

    expect(loaded).toEqual(saved);
    expect(JSON.parse(readFileSync(path.join(configDir, "storage.json"), "utf8")).dataRoot).toBe(path.resolve(dataRoot));
  });
});
