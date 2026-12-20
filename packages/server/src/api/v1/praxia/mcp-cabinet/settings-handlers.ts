import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import { mcpServersFromEnv } from "../agent/mcp.js";
import {
  generateMcpExternalToken,
  loadMcpExternalAccess,
  mcpExternalTokenFingerprint,
  resolveMcpExternalAccessPath,
  revokeMcpExternalToken,
  setMcpExternalSseEnabled,
} from "./external-access-store.js";

export interface McpExternalAccessInfoDto {
  unlocked: boolean;
  cabinetServerAvailable: boolean;
  backendPort: number;
  sseUrl: string;
  sseEnabled: boolean;
  hasToken: boolean;
  tokenFingerprint: string | null;
  tokenCreatedAt: string | null;
  dataDir: string | null;
  stdioServerPath: string | null;
  internalConnectorEnabled: boolean;
  /** Les réponses SSE externe sont anonymisées (PII redactée) avant envoi. */
  anonymizeEgress: boolean;
  docsPath: string;
}

function backendPort(): number {
  const raw = process.env.PORT?.trim() || "3001";
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : 3001;
}

function resolveDevCabinetMcpServerPath(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidate = join(here, "..", "..", "..", "..", "..", "praxia-mcp-cabinet", "dist", "server.js");
  return existsSync(candidate) ? candidate : null;
}

function internalCabinetConnectorEnabled(): boolean {
  const raw = process.env.PRAXIA_MCP_SERVERS;
  if (!raw) return false;
  return raw.includes("mcp-cabinet") || raw.includes("cabinet-data");
}

export function buildCursorSseConfig(sseUrl: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        "praxia-cabinet": {
          url: sseUrl,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  );
}

export function buildMcpExternalAccessInfo(): McpExternalAccessInfoDto {
  let access;
  try {
    access = loadMcpExternalAccess();
  } catch {
    access = { version: 1 as const, sseEnabled: false, token: null, tokenCreatedAt: null };
  }
  const port = backendPort();
  const dataDir = process.env.PRAXIA_DATA_DIR?.trim() || null;
  const stdioServerPath = resolveDevCabinetMcpServerPath();
  const dbUnlocked = Boolean(process.env.PRAXIA_DB_KEY?.trim());

  return {
    unlocked: dbUnlocked,
    cabinetServerAvailable: stdioServerPath !== null || mcpServersFromEnv().length > 0,
    backendPort: port,
    sseUrl: `http://127.0.0.1:${port}/v1/mcp/cabinet`,
    sseEnabled: access.sseEnabled,
    hasToken: access.token !== null,
    tokenFingerprint: access.token ? mcpExternalTokenFingerprint(access.token) : null,
    tokenCreatedAt: access.tokenCreatedAt,
    dataDir,
    stdioServerPath,
    internalConnectorEnabled: internalCabinetConnectorEnabled(),
    anonymizeEgress: true,
    docsPath: "docs/ops/mcp-external-setup.md",
  };
}

async function authOrFail(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<never> | null> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  return null;
}

export async function handleGetMcpExternalAccess(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<McpExternalAccessInfoDto>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;
  return { ok: true, status: 200, body: buildMcpExternalAccessInfo() };
}

export async function handlePatchMcpExternalAccess(
  body: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<McpExternalAccessInfoDto>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  const sseEnabled = Boolean(
    body && typeof body === "object" && (body as { sseEnabled?: unknown }).sseEnabled === true,
  );
  try {
    const access = loadMcpExternalAccess();
    if (sseEnabled && !access.token) {
      return praxiaError(400, "invalid_request_error", "token_required");
    }
    setMcpExternalSseEnabled(sseEnabled);
    return { ok: true, status: 200, body: buildMcpExternalAccessInfo() };
  } catch (err) {
    return praxiaError(
      500,
      "api_error",
      err instanceof Error ? err.message : "mcp_external_access_unavailable",
    );
  }
}

export async function handleGenerateMcpExternalToken(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<
  PraxiaOutcome<{ token: string; cursorConfig: string; info: McpExternalAccessInfoDto }>
> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  if (!process.env.PRAXIA_DB_KEY?.trim()) {
    return praxiaError(403, "invalid_request_error", "locked");
  }
  try {
    resolveMcpExternalAccessPath();
    const { token } = generateMcpExternalToken();
    const info = buildMcpExternalAccessInfo();
    return {
      ok: true,
      status: 200,
      body: { token, cursorConfig: buildCursorSseConfig(info.sseUrl, token), info },
    };
  } catch (err) {
    return praxiaError(
      500,
      "api_error",
      err instanceof Error ? err.message : "mcp_external_access_unavailable",
    );
  }
}

export async function handleRevokeMcpExternalToken(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<McpExternalAccessInfoDto>> {
  const denied = await authOrFail(bearer, ctx);
  if (denied) return denied;

  revokeMcpExternalToken();
  return { ok: true, status: 200, body: buildMcpExternalAccessInfo() };
}
