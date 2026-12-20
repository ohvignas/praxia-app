import { homedir } from "node:os";
import { join } from "node:path";
import type { IpcMain } from "electron";
import {
  generateMcpExternalToken,
  loadMcpExternalAccess,
  mcpExternalAccessPath,
  mcpExternalTokenFingerprint,
  revokeMcpExternalToken,
  setMcpExternalSseEnabled,
  type McpExternalAccessFile,
} from "./mcp-external-access.js";
import { loadMcpSettings, resolveCabinetMcpServerPath } from "./mcp-settings.js";

export interface McpExternalAccessInfo {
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

export function buildMcpExternalAccessInfo(opts: {
  configDir: string;
  isPackaged: boolean;
  resourcesPath: string;
  appRoot: string;
  backendPort: number;
  unlocked: boolean;
  dataDir: string | null;
}): McpExternalAccessInfo {
  const connectorOpts = {
    isPackaged: opts.isPackaged,
    resourcesPath: opts.resourcesPath,
    appRoot: opts.appRoot,
  };
  const access = loadMcpExternalAccess(opts.configDir);
  const mcpSettings = loadMcpSettings(opts.configDir);
  const stdioServerPath = resolveCabinetMcpServerPath(connectorOpts);
  const sseUrl = `http://127.0.0.1:${opts.backendPort}/v1/mcp/cabinet`;

  return {
    unlocked: opts.unlocked,
    cabinetServerAvailable: stdioServerPath !== null,
    backendPort: opts.backendPort,
    sseUrl,
    sseEnabled: access.sseEnabled,
    hasToken: access.token !== null,
    tokenFingerprint: access.token ? mcpExternalTokenFingerprint(access.token) : null,
    tokenCreatedAt: access.tokenCreatedAt,
    dataDir: opts.dataDir,
    stdioServerPath,
    internalConnectorEnabled: mcpSettings.enabled.includes("cabinet-data"),
    anonymizeEgress: true,
    docsPath: "docs/ops/mcp-external-setup.md",
  };
}

export function buildCursorSseConfig(sseUrl: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        "praxia-cabinet": {
          url: sseUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2,
  );
}

export function defaultDataDirHint(): string {
  return join(homedir(), "Library", "Application Support", "@praxia", "desktop");
}

export function accessFilePath(configDir: string): string {
  return mcpExternalAccessPath(configDir);
}

export type { McpExternalAccessFile };

export interface McpExternalAccessIpcDeps {
  getConfigDir: () => string;
  getBackendPort: () => number;
  isUnlocked: () => boolean;
  getDataDir: () => string | null;
  connectorOpts: { isPackaged: boolean; resourcesPath: string; appRoot: string };
}

/** Enregistre les handlers IPC accès MCP externe (Settings → MCP cabinet). */
export function registerMcpExternalAccessIpc(
  ipc: Pick<IpcMain, "handle">,
  deps: McpExternalAccessIpcDeps,
): void {
  const info = () =>
    buildMcpExternalAccessInfo({
      configDir: deps.getConfigDir(),
      isPackaged: deps.connectorOpts.isPackaged,
      resourcesPath: deps.connectorOpts.resourcesPath,
      appRoot: deps.connectorOpts.appRoot,
      backendPort: deps.getBackendPort(),
      unlocked: deps.isUnlocked(),
      dataDir: deps.getDataDir(),
    });

  ipc.handle("praxia:mcp-get-external-access", () => info());

  ipc.handle("praxia:mcp-set-external-sse", (_event, input: unknown) => {
    const sseEnabled = Boolean(
      input && typeof input === "object" && (input as { sseEnabled?: unknown }).sseEnabled === true,
    );
    const configDir = deps.getConfigDir();
    const current = loadMcpExternalAccess(configDir);
    if (sseEnabled && !current.token) {
      return { ok: false as const, reason: "token_required" };
    }
    setMcpExternalSseEnabled(configDir, sseEnabled);
    return { ok: true as const };
  });

  ipc.handle("praxia:mcp-generate-external-token", () => {
    if (!deps.isUnlocked()) {
      return { ok: false as const, reason: "locked" };
    }
    const configDir = deps.getConfigDir();
    const { token } = generateMcpExternalToken(configDir);
    const accessInfo = info();
    return {
      ok: true as const,
      token,
      cursorConfig: buildCursorSseConfig(accessInfo.sseUrl, token),
    };
  });

  ipc.handle("praxia:mcp-revoke-external-token", () => {
    revokeMcpExternalToken(deps.getConfigDir());
    return { ok: true as const };
  });
}
