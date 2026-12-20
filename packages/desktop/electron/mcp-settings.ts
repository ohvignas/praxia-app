// Connecteurs MCP curés (ADR-020 : liste first-party fermée, PAS d'ajout libre de
// serveurs côté renderer). Le toggle « + » active/désactive un connecteur ; au boot
// du backend, main injecte PRAXIA_MCP_SERVERS = JSON [{command,args,env}] que le
// backend consomme (mcp.ts → spawn stdio MCP). Préférence non secrète, stockée en
// clair dans userData (comme premium-llm-settings.json). Par défaut : tout OFF.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Forme injectée vers le backend. `env` = surcharge d'environnement du process MCP. */
export interface McpServerSpec {
  command: string;
  args: string[];
  env?: Record<string, string>;
  /** Le backend ne donne la clé de la base et le dossier de données qu'à un connecteur qui le déclare. */
  cabinetAccess?: boolean;
}

export interface CuratedConnector {
  id: string;
  label: string;
  description: string;
  /** Résout {command,args,env} pour le backend (PRAXIA_MCP_SERVERS), ou null si indisponible. */
  resolve: () => McpServerSpec | null;
}

export interface McpSettings {
  version: 1;
  /** ids de CURATED_CONNECTORS actuellement activés. */
  enabled: string[];
}

const CONFIG_FILENAME = "mcp-settings.json";

/**
 * Résout le chemin de @praxia/mcp-legal/dist/server.js :
 * — packagé : extraResources sous `<resources>/mcp-legal/server.js` ;
 * — dev : build du workspace `<appRoot>/../praxia-mcp-legal/dist/server.js`.
 * Renvoie null si le fichier n'existe pas (connecteur silencieusement ignoré).
 */
export function resolveLegalMcpServerPath(opts: {
  isPackaged: boolean;
  resourcesPath: string;
  appRoot: string;
}): string | null {
  const candidate = opts.isPackaged
    ? join(opts.resourcesPath, "mcp-legal", "server.js")
    : join(opts.appRoot, "..", "praxia-mcp-legal", "dist", "server.js");
  return existsSync(candidate) ? candidate : null;
}

/**
 * Résout le chemin de @praxia/mcp-cabinet/dist/server.js :
 * — packagé : extraResources sous `<resources>/mcp-cabinet/dist/server.js` ;
 * — dev : build du workspace `<appRoot>/../praxia-mcp-cabinet/dist/server.js`.
 * Renvoie null si le fichier n'existe pas (connecteur silencieusement ignoré).
 */
export function resolveCabinetMcpServerPath(opts: {
  isPackaged: boolean;
  resourcesPath: string;
  appRoot: string;
}): string | null {
  const candidate = opts.isPackaged
    ? join(opts.resourcesPath, "mcp-cabinet", "dist", "server.js")
    : join(opts.appRoot, "..", "praxia-mcp-cabinet", "dist", "server.js");
  return existsSync(candidate) ? candidate : null;
}

/**
 * Connecteurs first-party curés. `legal-deadlines` = @praxia/mcp-legal (outil
 * calculer_echeance, hors ligne). `command = process.execPath` (binaire Electron) ;
 * ELECTRON_RUN_AS_NODE=1 le fait tourner comme un Node pur pour exécuter server.js
 * (le transport stdio MCP n'hérite PAS de cette variable du parent — il faut la
 * passer explicitement, sinon le binaire ouvrirait une fenêtre Electron).
 */
export function curatedConnectors(opts: {
  isPackaged: boolean;
  resourcesPath: string;
  appRoot: string;
}): CuratedConnector[] {
  return [
    {
      id: "legal-deadlines",
      label: "Échéances juridiques",
      description: "Calcul de délais et d'échéances procédurales (hors ligne).",
      resolve: () => {
        const serverJs = resolveLegalMcpServerPath(opts);
        if (serverJs === null) return null;
        return {
          command: process.execPath,
          args: [serverJs],
          env: { ELECTRON_RUN_AS_NODE: "1" },
        };
      },
    },
    {
      id: "cabinet-data",
      label: "Données cabinet",
      description: "Clients, affaires et emails locaux (lecture).",
      resolve: () => {
        const serverJs = resolveCabinetMcpServerPath(opts);
        if (serverJs === null) return null;
        return {
          command: process.execPath,
          args: [serverJs],
          env: {
            ELECTRON_RUN_AS_NODE: "1",
            PRAXIA_MCP_CABINET_WRITE: "1",
          },
          cabinetAccess: true,
        };
      },
    },
  ];
}

function defaults(): McpSettings {
  return { version: 1, enabled: [] };
}

export function loadMcpSettings(configDir: string): McpSettings {
  const configPath = join(configDir, CONFIG_FILENAME);
  if (!existsSync(configPath)) return defaults();
  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<McpSettings>;
    if (parsed.version !== 1) return defaults();
    return {
      version: 1,
      enabled: Array.isArray(parsed.enabled)
        ? parsed.enabled.filter((id): id is string => typeof id === "string")
        : [],
    };
  } catch {
    return defaults();
  }
}

export function saveMcpSettings(configDir: string, settings: McpSettings): void {
  const next: McpSettings = { version: 1, enabled: settings.enabled };
  writeFileSync(join(configDir, CONFIG_FILENAME), JSON.stringify(next, null, 2), { mode: 0o600 });
}

/**
 * Map les ids activés → connector.resolve(), filtre les nulls (build absent).
 * C'est ce tableau qui est sérialisé dans PRAXIA_MCP_SERVERS.
 */
export function resolveEnabledServers(
  settings: McpSettings,
  connectors: CuratedConnector[],
): McpServerSpec[] {
  const byId = new Map(connectors.map((c) => [c.id, c]));
  const specs: McpServerSpec[] = [];
  for (const id of settings.enabled) {
    const connector = byId.get(id);
    if (!connector) continue;
    const spec = connector.resolve();
    if (spec !== null) specs.push(spec);
  }
  return specs;
}
