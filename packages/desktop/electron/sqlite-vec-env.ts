import { existsSync } from "node:fs";
import path from "node:path";

/** Nom de fichier de l'extension vec0 par préfixe de plateforme. */
const VEC_FILENAME: Record<string, string> = {
  darwin: "vec0.dylib",
  win32: "vec0.dll",
  linux: "vec0.so",
};

/**
 * Résout le chemin de l'extension sqlite-vec bundlée (data file, pas d'ABI).
 * Packagée → process.resourcesPath/sqlite-vec/<platform-arch>/vec0.<ext>.
 * Dev → desktopRoot/resources/sqlite-vec/<platform-arch>/vec0.<ext>.
 * Override par PRAXIA_SQLITE_VEC_PATH. Fichier absent → {} (le backend dégrade
 * en FTS-only — jamais bloquant).
 */
export function resolveSqliteVecEnv(input: {
  isPackaged: boolean;
  resourcesPath: string;
  desktopRoot: string;
  platformArch?: string;
  env: NodeJS.ProcessEnv;
}): NodeJS.ProcessEnv {
  const fromEnv = input.env.PRAXIA_SQLITE_VEC_PATH?.trim();
  if (fromEnv) return { PRAXIA_SQLITE_VEC_PATH: fromEnv };

  const platformArch = input.platformArch ?? `${process.platform}-${process.arch}`;
  const platformKey = platformArch.split("-")[0]!;
  const filename = VEC_FILENAME[platformKey];
  if (!filename) return {};

  const resourcesRoot = input.isPackaged
    ? input.resourcesPath
    : path.join(input.desktopRoot, "resources");
  const candidate = path.join(resourcesRoot, "sqlite-vec", platformArch, filename);
  if (!existsSync(candidate)) return {};
  return { PRAXIA_SQLITE_VEC_PATH: candidate };
}
