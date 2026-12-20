import { randomBytes, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface McpExternalAccessFile {
  version: 1;
  sseEnabled: boolean;
  token: string | null;
  tokenCreatedAt: string | null;
}

function defaults(): McpExternalAccessFile {
  return { version: 1, sseEnabled: false, token: null, tokenCreatedAt: null };
}

export function resolveMcpExternalAccessPath(): string {
  const path = process.env.PRAXIA_MCP_EXTERNAL_ACCESS_FILE?.trim();
  if (!path) throw new Error("PRAXIA_MCP_EXTERNAL_ACCESS_FILE manquant");
  return path;
}

export function loadMcpExternalAccess(configPath?: string): McpExternalAccessFile {
  const filePath = configPath ?? resolveMcpExternalAccessPath();
  if (!existsSync(filePath)) return defaults();
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as Partial<McpExternalAccessFile>;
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

export function saveMcpExternalAccess(settings: McpExternalAccessFile, configPath?: string): void {
  const filePath = configPath ?? resolveMcpExternalAccessPath();
  mkdirSync(dirname(filePath), { recursive: true });
  const next: McpExternalAccessFile = {
    version: 1,
    sseEnabled: settings.sseEnabled,
    token: settings.token,
    tokenCreatedAt: settings.tokenCreatedAt,
  };
  writeFileSync(filePath, JSON.stringify(next, null, 2), { mode: 0o600 });
}

export function setMcpExternalSseEnabled(
  sseEnabled: boolean,
  configPath?: string,
): McpExternalAccessFile {
  const current = loadMcpExternalAccess(configPath);
  const next = { ...current, sseEnabled };
  saveMcpExternalAccess(next, configPath);
  return next;
}

export function generateMcpExternalToken(configPath?: string): {
  settings: McpExternalAccessFile;
  token: string;
} {
  const token = randomBytes(32).toString("base64url");
  const next: McpExternalAccessFile = {
    version: 1,
    sseEnabled: true,
    token,
    tokenCreatedAt: new Date().toISOString(),
  };
  saveMcpExternalAccess(next, configPath);
  return { settings: next, token };
}

export function revokeMcpExternalToken(configPath?: string): McpExternalAccessFile {
  const current = loadMcpExternalAccess(configPath);
  const next: McpExternalAccessFile = {
    ...current,
    token: null,
    tokenCreatedAt: null,
    sseEnabled: false,
  };
  saveMcpExternalAccess(next, configPath);
  return next;
}

export function mcpExternalTokenFingerprint(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(-8);
}
