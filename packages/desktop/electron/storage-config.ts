import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface PraxiaStorageLayout {
  dataRoot: string;
  serverStorageDir: string;
  // legacy: conservé pour nettoyer les installs existantes (nom de fichier historique anythingllm.db).
  anythingLlmDatabasePath: string;
  collectorRoot: string;
  collectorHotdir: string;
  ollamaHomeDir: string;
  ollamaModelsDir: string;
}

export interface PraxiaStorageConfig extends PraxiaStorageLayout {
  version: 1;
  selectedAt: string;
}

const CONFIG_FILENAME = "storage.json";

export function resolveStorageLayout(dataRoot: string): PraxiaStorageLayout {
  const root = path.resolve(dataRoot);
  const serverStorageDir = path.join(root, "server", "storage");
  const collectorRoot = path.join(root, "collector");
  return {
    dataRoot: root,
    serverStorageDir,
    // legacy: conservé pour nettoyer les installs existantes (nom de fichier historique anythingllm.db).
    anythingLlmDatabasePath: path.join(serverStorageDir, "anythingllm.db"),
    collectorRoot,
    collectorHotdir: path.join(collectorRoot, "hotdir"),
    ollamaHomeDir: path.join(root, "ollama", "home"),
    ollamaModelsDir: path.join(root, "ollama", "models"),
  };
}

export function prepareStorageLayout(dataRoot: string): PraxiaStorageLayout {
  const layout = resolveStorageLayout(dataRoot);
  mkdirSync(layout.serverStorageDir, { recursive: true });
  mkdirSync(path.join(layout.serverStorageDir, "tmp"), { recursive: true });
  mkdirSync(layout.collectorHotdir, { recursive: true });
  mkdirSync(path.join(layout.collectorRoot, "storage", "tmp"), { recursive: true });
  mkdirSync(path.join(layout.collectorRoot, "storage", "models"), { recursive: true });
  mkdirSync(layout.ollamaHomeDir, { recursive: true });
  mkdirSync(layout.ollamaModelsDir, { recursive: true });
  return layout;
}

export function loadStorageConfig(configDir: string): PraxiaStorageConfig | null {
  const configPath = path.join(configDir, CONFIG_FILENAME);
  if (!existsSync(configPath)) return null;
  const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<PraxiaStorageConfig>;
  if (parsed.version !== 1 || typeof parsed.dataRoot !== "string") return null;
  const layout = resolveStorageLayout(parsed.dataRoot);
  return {
    version: 1,
    selectedAt: typeof parsed.selectedAt === "string" ? parsed.selectedAt : new Date(0).toISOString(),
    ...layout,
  };
}

export function saveStorageConfig(configDir: string, dataRoot: string): PraxiaStorageConfig {
  mkdirSync(configDir, { recursive: true });
  const layout = prepareStorageLayout(dataRoot);
  const config: PraxiaStorageConfig = {
    version: 1,
    selectedAt: new Date().toISOString(),
    ...layout,
  };
  writeFileSync(path.join(configDir, CONFIG_FILENAME), JSON.stringify(config, null, 2), "utf8");
  return config;
}
