import { randomBytes, createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface McpExternalAccessFile {
  version: 1;
  /** Accès HTTP/SSE localhost autorisé quand true + token présent. */
  sseEnabled: boolean;
  /** Token en clair (fichier mode 600). Lu par le backend via PRAXIA_MCP_EXTERNAL_ACCESS_FILE. */
  token: string | null;
  tokenCreatedAt: string | null;
}

const CONFIG_FILENAME = "mcp-external-access.json";

function defaults(): McpExternalAccessFile {
  return { version: 1, sseEnabled: false, token: null, tokenCreatedAt: null };
}

export function mcpExternalAccessPath(configDir: string): string {
  return join(configDir, CONFIG_FILENAME);
}

export function loadMcpExternalAccess(configDir: string): McpExternalAccessFile {
  const configPath = mcpExternalAccessPath(configDir);
  if (!existsSync(configPath)) return defaults();
  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<McpExternalAccessFile>;
    if (parsed.version !== 1) return defaults();
    return {
      version: 1,
      sseEnabled: parsed.sseEnabled === true,
      token: typeof parsed.token === "string" && parsed.token.length >= 32 ? parsed.token : null,
      tokenCreatedAt: typeof parsed.tokenCreatedAt === "string" ? parsed.tokenCreatedAt : null,
    };
  } catch {
    return defaults();
  }
}

export function saveMcpExternalAccess(configDir: string, settings: McpExternalAccessFile): void {
  const next: McpExternalAccessFile = {
    version: 1,
    sseEnabled: settings.sseEnabled,
    token: settings.token,
    tokenCreatedAt: settings.tokenCreatedAt,
  };
  writeFileSync(mcpExternalAccessPath(configDir), JSON.stringify(next, null, 2), { mode: 0o600 });
}

export function setMcpExternalSseEnabled(configDir: string, sseEnabled: boolean): McpExternalAccessFile {
  const current = loadMcpExternalAccess(configDir);
  const next = { ...current, sseEnabled };
  saveMcpExternalAccess(configDir, next);
  return next;
}

/** Génère un token aléatoire (base64url, 43 car.). Renvoie le token en clair une seule fois côté UI. */
export function generateMcpExternalToken(configDir: string): { settings: McpExternalAccessFile; token: string } {
  const token = randomBytes(32).toString("base64url");
  const next: McpExternalAccessFile = {
    version: 1,
    sseEnabled: true,
    token,
    tokenCreatedAt: new Date().toISOString(),
  };
  saveMcpExternalAccess(configDir, next);
  return { settings: next, token };
}

export function revokeMcpExternalToken(configDir: string): McpExternalAccessFile {
  const current = loadMcpExternalAccess(configDir);
  const next: McpExternalAccessFile = {
    ...current,
    token: null,
    tokenCreatedAt: null,
    sseEnabled: false,
  };
  saveMcpExternalAccess(configDir, next);
  return next;
}

/** Empreinte affichable dans l'UI (8 derniers caractères du hash). */
export function mcpExternalTokenFingerprint(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(-8);
}
