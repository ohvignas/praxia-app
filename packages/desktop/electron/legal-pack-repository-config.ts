import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface LegalPackRepositoryConfig {
  repositoryBaseUrl: string;
  signaturePublicKey: string;
}

export interface ResolveLegalPackRepositoryConfigInput {
  env: NodeJS.ProcessEnv;
  isPackaged: boolean;
  resourcesPath: string;
  electronDir: string;
}

/**
 * Returns true if the URL uses https:, or if it is http://localhost or
 * http://127.0.0.1 (allowed for local dev/tests). Returns false for any other
 * scheme (e.g. http:// pointing to a remote host) or for invalid URLs.
 *
 * Exported so it can be unit-tested independently and reused in main.ts.
 */
export function isHttpsOrLocalhost(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol === "https:") return true;
  if (parsed.protocol === "http:") {
    return parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  }
  return false;
}

export function resolveLegalPackRepositoryConfig(
  input: ResolveLegalPackRepositoryConfigInput,
): LegalPackRepositoryConfig | null {
  const resourceRoot = input.isPackaged
    ? input.resourcesPath
    : resolve(input.electronDir, "..", "resources");
  const legalPacksRoot = join(resourceRoot, "legal-packs");
  // App empaquetée : dépôt et clé de signature du BUILD seulement (fichiers embarqués). Une clé posée hors de l'app
  // (`launchctl setenv`) neutraliserait le contrôle d'authenticité des packs juridiques. Développement : l'env d'abord.
  const env: NodeJS.ProcessEnv = input.isPackaged ? {} : input.env;
  const repositoryBaseUrl =
    env.PRAXIA_LEGAL_PACK_REPOSITORY?.trim() || readOptionalText(join(legalPacksRoot, "repository-url.txt"));
  const envPublicKey = env.PRAXIA_LEGAL_PACK_PUBLIC_KEY?.replace(/\\n/g, "\n").trim();
  const bundledPublicKey = readOptionalText(join(legalPacksRoot, "public-key.pem"));
  const signaturePublicKey = envPublicKey || bundledPublicKey;
  if (!repositoryBaseUrl || !signaturePublicKey) return null;
  if (!isHttpsOrLocalhost(repositoryBaseUrl)) {
    console.error(
      `[legal-pack] repositoryBaseUrl rejected — scheme must be https (got ${new URL(repositoryBaseUrl).protocol}). Refusing to send Bearer tokens over plain HTTP.`,
    );
    return null;
  }
  return { repositoryBaseUrl, signaturePublicKey };
}

function readOptionalText(path: string): string {
  if (!existsSync(path)) return "";
  return readFileSync(path, "utf8").trim();
}
