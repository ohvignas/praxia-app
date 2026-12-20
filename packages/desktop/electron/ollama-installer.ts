// ollama-installer — résout le chemin du binaire Ollama à utiliser.
//
// Stratégie de résolution :
//   1. Binaire bundlé dans resources/ollama/{platform-arch}/ollama[.exe]
//   2. Sinon → throw OllamaBinaryMissingError (le main process doit tomber gracieusement)
//
// Aucune installation à l'exécution en v1 : c'est `scripts/fetch-ollama.sh` qui s'en
// charge avant le build de production.
import { existsSync } from "node:fs";
import path from "node:path";

export class OllamaBinaryMissingError extends Error {
  readonly platformKey: string;
  readonly searchedPaths: readonly string[];

  constructor(platformKey: string, searchedPaths: readonly string[]) {
    super(
      `Ollama binary not found for ${platformKey}. Searched: ${searchedPaths.join(", ")}.`,
    );
    this.name = "OllamaBinaryMissingError";
    this.platformKey = platformKey;
    this.searchedPaths = searchedPaths;
  }
}

export interface ResolveOptions {
  platform: NodeJS.Platform;
  arch: string;
  resourcesPath: string;
  // Gardé pour compatibilité de tests anciens ; volontairement ignoré pour ne pas
  // masquer un bundle incomplet avec une installation système.
  whichLookup?: (cmd: string) => string | null;
}

const SUPPORTED_TARGETS: ReadonlyMap<string, { dir: string; exe: string }> = new Map([
  ["darwin-arm64", { dir: "darwin-arm64", exe: "ollama" }],
  ["darwin-x64", { dir: "darwin-x64", exe: "ollama" }],
  ["linux-x64", { dir: "linux-x64", exe: "ollama" }],
  ["win32-x64", { dir: "win32-x64", exe: "ollama.exe" }],
]);

export function resolveOllamaBinary(options: ResolveOptions): string {
  const platformKey = `${options.platform}-${options.arch}`;
  const target = SUPPORTED_TARGETS.get(platformKey);
  const searched: string[] = [];

  if (target !== undefined) {
    const bundled = path.join(options.resourcesPath, "ollama", target.dir, target.exe);
    searched.push(bundled);
    if (existsSync(bundled)) return bundled;
  }

  throw new OllamaBinaryMissingError(platformKey, searched);
}
