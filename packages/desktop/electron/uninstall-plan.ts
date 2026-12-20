import { existsSync, lstatSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import type { PraxiaStorageLayout } from "./storage-config";
import { formatBytes } from "./format-units";

export type UninstallRemovalMode = "delete" | "empty-dir-only";

export interface UninstallTarget {
  id: string;
  label: string;
  description: string;
  path: string;
  exists: boolean;
  bytes: number;
  sizeLabel: string;
  selected: boolean;
  optional: boolean;
  removalMode: UninstallRemovalMode;
}

export interface UninstallPreview {
  confirmationPhrase: "SUPPRIMER PRAXIA";
  selectedBytes: number;
  selectedSizeLabel: string;
  targets: UninstallTarget[];
  warnings: string[];
}

export interface BuildUninstallPreviewInput {
  homeDir: string;
  storage: PraxiaStorageLayout | null;
  userDataDir: string;
  preferencesPath: string;
  webKitDir: string;
  appBundlePath: string | null;
}

export interface CreateUninstallScriptInput {
  appPid: number;
  logPath: string;
  targets: UninstallTarget[];
  emptyDirs: string[];
}

const CONFIRMATION_PHRASE = "SUPPRIMER PRAXIA";

const FORBIDDEN_EXACT_PATHS = new Set([
  "/",
  "/Users",
  "/Applications",
  "/Library",
  "/System",
  "/usr",
  "/bin",
  "/sbin",
  "/var",
  "/private",
  "/tmp",
]);

export function buildUninstallPreview(input: BuildUninstallPreviewInput): UninstallPreview {
  const warnings: string[] = [];
  const targets: UninstallTarget[] = [];

  const addTarget = (target: {
    id: string;
    label: string;
    description: string;
    targetPath: string;
    defaultSelected: boolean;
    optional: boolean;
    removalMode: UninstallRemovalMode;
  }) => {
    const resolvedPath = path.resolve(target.targetPath);
    const exists = pathExists(resolvedPath);
    const unsafe = isUnsafeRemovalPath(resolvedPath, input.homeDir);
    if (unsafe) {
      warnings.push(`Chemin refusé par sécurité : ${target.label} (${resolvedPath}).`);
    }
    const bytes = exists && target.removalMode === "delete" ? pathSize(resolvedPath) : 0;
    targets.push({
      id: target.id,
      label: target.label,
      description: target.description,
      path: resolvedPath,
      exists,
      bytes,
      sizeLabel: formatBytes(bytes),
      selected: exists && target.defaultSelected && !unsafe,
      optional: target.optional,
      removalMode: target.removalMode,
    });
  };

  if (input.storage !== null) {
    addTarget({
      id: "server-storage",
      label: "Données des affaires",
      description: "Base de données locale chiffrée, pièces importées, index et métadonnées de recherche.",
      targetPath: path.join(input.storage.dataRoot, "server"),
      defaultSelected: true,
      optional: false,
      removalMode: "delete",
    });
    addTarget({
      id: "collector",
      label: "Collecteur de documents",
      description: "Files de traitement, hotdir et fichiers temporaires du collecteur local.",
      targetPath: input.storage.collectorRoot,
      defaultSelected: true,
      optional: false,
      removalMode: "delete",
    });
    addTarget({
      id: "ollama",
      label: "Modèles IA locaux",
      description: "Modèles téléchargés par l'Ollama embarqué et son répertoire local.",
      targetPath: path.join(input.storage.dataRoot, "ollama"),
      defaultSelected: true,
      optional: false,
      removalMode: "delete",
    });
    addTarget({
      id: "legal-knowledge",
      label: "Bases juridiques locales",
      description: "Bibliothèque juridique installée sur cet ordinateur pour Praxia (sources signées).",
      targetPath: path.join(input.storage.dataRoot, "legal-knowledge"),
      defaultSelected: true,
      optional: false,
      removalMode: "delete",
    });
    addTarget({
      id: "storage-root",
      label: "Dossier Praxia vide",
      description: "Le dossier choisi sera seulement retiré s'il est vide après nettoyage.",
      targetPath: input.storage.dataRoot,
      defaultSelected: true,
      optional: true,
      removalMode: "empty-dir-only",
    });
  }

  addTarget({
    id: "user-data",
    label: "Réglages Praxia",
    description: "Onboarding, choix du stockage, pays juridique, cache Electron et état local.",
    targetPath: input.userDataDir,
    defaultSelected: true,
    optional: false,
    removalMode: "delete",
  });
  addTarget({
    id: "preferences",
    label: "Préférences macOS",
    description: "Fichier de préférences macOS lié à Praxia.",
    targetPath: input.preferencesPath,
    defaultSelected: true,
    optional: true,
    removalMode: "delete",
  });
  addTarget({
    id: "webkit",
    label: "Cache WebKit macOS",
    description: "Cache système créé par macOS pour l'application Praxia s'il existe.",
    targetPath: input.webKitDir,
    defaultSelected: true,
    optional: true,
    removalMode: "delete",
  });

  if (input.appBundlePath !== null) {
    addTarget({
      id: "app-bundle",
      label: "Application Praxia",
      description: "Le fichier .app lancé actuellement. À cocher seulement pour retirer l'application elle-même.",
      targetPath: input.appBundlePath,
      defaultSelected: false,
      optional: true,
      removalMode: "delete",
    });
  }

  const selectedBytes = targets
    .filter((target) => target.selected && target.removalMode === "delete")
    .reduce((sum, target) => sum + target.bytes, 0);

  return {
    confirmationPhrase: CONFIRMATION_PHRASE,
    selectedBytes,
    selectedSizeLabel: formatBytes(selectedBytes),
    targets,
    warnings,
  };
}

export function createUninstallScript(input: CreateUninstallScriptInput): string {
  const deleteLines = input.targets
    .filter((target) => target.selected && target.exists && target.removalMode === "delete")
    .map((target) => {
      const quotedPath = shellQuote(target.path);
      return [
        `echo "Suppression: ${target.label}"`,
        `if [[ -e ${quotedPath} || -L ${quotedPath} ]]; then`,
        `  /bin/rm -rf -- ${quotedPath}`,
        "fi",
      ].join("\n");
    })
    .join("\n\n");

  const emptyDirLines = input.emptyDirs
    .map((emptyDir) => {
      const quotedPath = shellQuote(emptyDir);
      return [
        `echo "Retrait si vide: ${emptyDir}"`,
        `if [[ -d ${quotedPath} ]]; then`,
        `  /bin/rmdir -- ${quotedPath} 2>/dev/null || true`,
        "fi",
      ].join("\n");
    })
    .join("\n\n");

  return [
    "#!/bin/zsh",
    "set -u",
    `LOG_PATH=${shellQuote(input.logPath)}`,
    "exec >> \"$LOG_PATH\" 2>&1",
    "echo \"Praxia uninstall started at $(/bin/date -u '+%Y-%m-%dT%H:%M:%SZ')\"",
    `while /bin/kill -0 ${Math.trunc(input.appPid)} 2>/dev/null; do`,
    "  /bin/sleep 0.2",
    "done",
    deleteLines,
    emptyDirLines,
    "echo \"Praxia uninstall finished at $(/bin/date -u '+%Y-%m-%dT%H:%M:%SZ')\"",
    "",
  ]
    .filter((line) => line.length > 0)
    .join("\n");
}

function pathExists(targetPath: string): boolean {
  try {
    return existsSync(targetPath);
  } catch {
    return false;
  }
}

function pathSize(targetPath: string): number {
  try {
    const stats = lstatSync(targetPath);
    if (stats.isSymbolicLink()) return 0;
    if (!stats.isDirectory()) return stats.size;
    return readdirSync(targetPath).reduce((sum, entry) => sum + pathSize(path.join(targetPath, entry)), 0);
  } catch {
    try {
      return statSync(targetPath).size;
    } catch {
      return 0;
    }
  }
}

function isUnsafeRemovalPath(candidatePath: string, homeDir: string): boolean {
  const resolved = path.resolve(candidatePath);
  const resolvedHome = path.resolve(homeDir);
  if (resolved === path.parse(resolved).root) return true;
  if (resolved === resolvedHome) return true;
  if (FORBIDDEN_EXACT_PATHS.has(resolved)) return true;
  return false;
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}
