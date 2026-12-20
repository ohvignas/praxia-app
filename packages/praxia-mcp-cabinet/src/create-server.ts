import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerCabinetReadTools } from "./register-read-tools.js";
import { registerCabinetWriteTools } from "./register-write-tools.js";
import { setCabinetMcpAnonymizeEgress } from "./server-context.js";
import { writeToolsEnabled } from "./helpers.js";

export interface CreateCabinetMcpServerOptions {
  /** Force l'activation des tools d'écriture (défaut : env PRAXIA_MCP_CABINET_WRITE). */
  allowWrite?: boolean;
  /**
   * Anonymise les réponses tools (PII redactée) — activé pour l'accès MCP externe
   * (SSE localhost + token). Le connecteur stdio interne (agent Praxia local) reste en clair.
   */
  anonymizeEgress?: boolean;
}

export function createCabinetMcpServer(opts?: CreateCabinetMcpServerOptions): McpServer {
  setCabinetMcpAnonymizeEgress(opts?.anonymizeEgress ?? false);
  const server = new McpServer({ name: "praxia-mcp-cabinet", version: "0.1.0" });
  registerCabinetReadTools(server);
  const allowWrite = opts?.allowWrite ?? writeToolsEnabled();
  if (allowWrite) {
    registerCabinetWriteTools(server);
  }
  return server;
}
