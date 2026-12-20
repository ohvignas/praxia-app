import { createMCPClient } from "@ai-sdk/mcp";
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from "@modelcontextprotocol/sdk/client/stdio.js";
import type { ToolSet } from "ai";
import { SecretFdStdioTransport } from "./secret-fd-stdio-transport.js";

export interface McpServerConfig {
  command: string;
  args: string[];
  /**
   * Surcharge d'environnement du process MCP (stdio). Indispensable pour le
   * connecteur `legal-deadlines` : son `command` est le binaire Electron, qui doit
   * tourner avec ELECTRON_RUN_AS_NODE=1 — variable que le transport stdio MCP
   * n'hérite PAS du parent (allow-list restreinte), donc on la passe explicitement.
   */
  env?: Record<string, string>;
  /**
   * Le connecteur lit les données du cabinet : lui seul reçoit la clé de la base chiffrée (par le descripteur 3, jamais
   * par l'environnement, #520), le dossier de données et l'identifiant du cabinet. Absent ou faux (ex. calcul
   * d'échéances, hors ligne) : rien de tout cela.
   */
  cabinetAccess?: boolean;
}

/** Variables du cabinet héritées par l'environnement : pas de secret ici, la clé de la base passe par le descripteur 3. */
const INHERITED_MCP_ENV_KEYS = ["PRAXIA_DATA_DIR", "PRAXIA_CABINET_ID"] as const;

/** Hérite le dossier et le cabinet du process parent, UNIQUEMENT vers un serveur MCP déclaré `cabinetAccess`. */
function inheritParentMcpEnv(spec: McpServerConfig): Record<string, string> {
  const inherited: Record<string, string> = {};
  for (const key of spec.cabinetAccess === true ? INHERITED_MCP_ENV_KEYS : []) {
    const value = process.env[key]?.trim();
    if (value) inherited[key] = value;
  }
  return { ...inherited, ...spec.env };
}

/**
 * Environnement COMPLET d'un serveur MCP lancé en stdio : la liste sûre du SDK (PATH, HOME…), le dossier et le cabinet,
 * et la surcharge du serveur. Rien d'autre du backend n'est hérité : ni clé de la base, ni clé de licence, ni jetons.
 */
export function mcpProcessEnv(spec: McpServerConfig): Record<string, string> {
  return { ...getDefaultEnvironment(), ...inheritParentMcpEnv(spec) };
}

/** Parse PRAXIA_MCP_SERVERS = JSON [{command,args}]. Vide/malformé → []. */
export function mcpServersFromEnv(): McpServerConfig[] {
  const raw = process.env.PRAXIA_MCP_SERVERS;
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is McpServerConfig =>
        !!s &&
        typeof s === "object" &&
        typeof (s as McpServerConfig).command === "string" &&
        Array.isArray((s as McpServerConfig).args) &&
        ((s as McpServerConfig).env === undefined ||
          (typeof (s as McpServerConfig).env === "object" &&
            (s as McpServerConfig).env !== null &&
            Object.values((s as McpServerConfig).env as Record<string, unknown>).every(
              (v) => typeof v === "string",
            ))),
    );
  } catch {
    return [];
  }
}

/** Clé de la base détenue par le backend, remise au seul connecteur `cabinetAccess` par le descripteur 3. */
function cabinetSecrets(): Record<string, string> {
  const key = process.env.PRAXIA_DB_KEY?.trim();
  return key ? { PRAXIA_DB_KEY: key } : {};
}

function transportFor(s: McpServerConfig): StdioClientTransport | SecretFdStdioTransport {
  // Le SDK n'inclut l'env safe-list (PATH, HOME…) que si `env` est absent. Dès qu'on fournit une surcharge, on la
  // fusionne par-dessus ces défauts pour ne pas priver le process MCP de PATH (cf. `mcpProcessEnv`).
  const env = mcpProcessEnv(s);
  if (s.cabinetAccess === true) {
    // La clé ne voyage que par le descripteur 3, même si l'env déclaré du connecteur en porte une.
    delete env.PRAXIA_DB_KEY;
    return new SecretFdStdioTransport({ command: s.command, args: s.args, env, secrets: cabinetSecrets() });
  }
  return new StdioClientTransport({ command: s.command, args: s.args, env });
}

/**
 * Connecte chaque serveur MCP (stdio), agrège leurs outils. Renvoie aussi un close().
 * Anti-fuite : en cas d'échec PARTIEL (serveur N qui ne démarre pas, ou tools() qui
 * échoue), les clients déjà créés sont fermés avant de propager l'erreur — aucun
 * processus stdio orphelin. `close()` est idempotent (le client MCP ignore un
 * second close) et tolère un client déjà mort.
 */
export async function loadMcpTools(
  servers: McpServerConfig[],
): Promise<{ tools: ToolSet; close: () => Promise<void> }> {
  if (servers.length === 0) return { tools: {}, close: async () => {} };
  const clients: Awaited<ReturnType<typeof createMCPClient>>[] = [];
  const close = async (): Promise<void> => {
    await Promise.all(clients.map((c) => c.close().catch(() => {})));
  };
  try {
    // Séquentiel : on n'enregistre que les clients réellement créés, pour pouvoir
    // tous les fermer si le suivant échoue (Promise.all perdrait les déjà-résolus).
    for (const s of servers) {
      clients.push(await createMCPClient({ transport: transportFor(s) }));
    }
    const toolSets = await Promise.all(clients.map((c) => c.tools()));
    const tools: ToolSet = Object.assign({}, ...toolSets) as ToolSet;
    return { tools, close };
  } catch (err) {
    await close();
    throw err;
  }
}
