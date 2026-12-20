import { apiFetch } from "./client";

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
  anonymizeEgress: boolean;
  docsPath: string;
}

export async function fetchMcpExternalAccess(): Promise<McpExternalAccessInfo> {
  return apiFetch<McpExternalAccessInfo>("/v1/settings/mcp-external-access");
}

export async function patchMcpExternalSse(sseEnabled: boolean): Promise<McpExternalAccessInfo> {
  return apiFetch<McpExternalAccessInfo>("/v1/settings/mcp-external-access", {
    method: "PATCH",
    body: JSON.stringify({ sseEnabled }),
  });
}

export async function generateMcpExternalToken(): Promise<{
  token: string;
  cursorConfig: string;
  info: McpExternalAccessInfo;
}> {
  return apiFetch("/v1/settings/mcp-external-access/token", { method: "POST" });
}

export async function revokeMcpExternalToken(): Promise<McpExternalAccessInfo> {
  return apiFetch<McpExternalAccessInfo>("/v1/settings/mcp-external-access/token", {
    method: "DELETE",
  });
}
