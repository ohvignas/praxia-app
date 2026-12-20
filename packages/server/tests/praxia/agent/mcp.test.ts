import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { mcpServersFromEnv, loadMcpTools, mcpProcessEnv } from "../../../src/api/v1/praxia/agent/mcp";

// Chemin ABSOLU vers le serveur MCP construit (la cwd vitest = packages/server,
// donc on remonte depuis ce fichier de test jusqu'à la racine du dépôt).
const mcpServerPath = fileURLToPath(
  new URL("../../../../praxia-mcp-legal/dist/server.js", import.meta.url),
);

// Le test d'intégration stdio a besoin du serveur MCP CONSTRUIT. turbo le construit via
// la dépendance @praxia/mcp-legal de @praxia/server (^build). Sans build, le test ÉCHOUE
// (jamais ignoré : un « vert » sans lui serait un faux vert).
function requireMcpServerBuilt(): void {
  if (!existsSync(mcpServerPath)) {
    throw new Error(`${mcpServerPath} introuvable : compiler le serveur MCP avant les tests : pnpm --filter @praxia/mcp-legal build`);
  }
}

describe("mcpServersFromEnv", () => {
  it("[] si non défini", () => {
    delete process.env.PRAXIA_MCP_SERVERS;
    expect(mcpServersFromEnv()).toEqual([]);
  });
  it("[] si JSON invalide", () => {
    process.env.PRAXIA_MCP_SERVERS = "{nope";
    expect(mcpServersFromEnv()).toEqual([]);
    delete process.env.PRAXIA_MCP_SERVERS;
  });
  it("parse une config valide", () => {
    process.env.PRAXIA_MCP_SERVERS = JSON.stringify([{ command: "node", args: ["x.js"] }]);
    expect(mcpServersFromEnv()).toEqual([{ command: "node", args: ["x.js"] }]);
    delete process.env.PRAXIA_MCP_SERVERS;
  });
});

describe("connecteur des échéances : aucun secret du cabinet", () => {
  it(
    "lancé sans accès cabinet alors que le backend détient la clé de la base, il calcule une échéance",
    async () => {
      requireMcpServerBuilt();
      const before = process.env.PRAXIA_DB_KEY;
      process.env.PRAXIA_DB_KEY = "cle-de-base-fictive-0002";
      try {
        // Même forme que le connecteur « legal-deadlines » de l'app : pas de `cabinetAccess`.
        const spec = { command: process.execPath, args: [mcpServerPath], env: { ELECTRON_RUN_AS_NODE: "1" } };
        expect(mcpProcessEnv(spec).PRAXIA_DB_KEY).toBeUndefined();
        const { tools, close } = await loadMcpTools([spec]);
        try {
          const tool = tools.calculer_echeance as unknown as { execute: (i: unknown, o: unknown) => Promise<unknown> };
          const out = await tool.execute({ point_de_depart: "2026-11-02", delai_jours: 15 }, { toolCallId: "t1", messages: [] });
          expect(JSON.stringify(out)).toContain("2026-11-17");
        } finally {
          await close();
        }
      } finally {
        if (before === undefined) delete process.env.PRAXIA_DB_KEY;
        else process.env.PRAXIA_DB_KEY = before;
      }
    },
    20000,
  );
});

describe("connecteur Données cabinet : clé de la base hors de l'environnement (#520)", () => {
  it("cabinetAccess : PRAXIA_DB_KEY absente de l'environnement de lancement", () => {
    const before = process.env.PRAXIA_DB_KEY;
    process.env.PRAXIA_DB_KEY = "ab".repeat(32);
    try {
      expect(mcpProcessEnv({ command: "x", args: [], cabinetAccess: true }).PRAXIA_DB_KEY).toBeUndefined();
    } finally {
      if (before === undefined) delete process.env.PRAXIA_DB_KEY;
      else process.env.PRAXIA_DB_KEY = before;
    }
  });
});

describe("loadMcpTools", () => {
  it("aucun serveur → {} + close no-op", async () => {
    const { tools, close } = await loadMcpTools([]);
    expect(tools).toEqual({});
    await close();
  });
  it(
    "charge les outils d'un serveur stdio réel (calculer_echeance)",
    async () => {
      requireMcpServerBuilt();
      const { tools, close } = await loadMcpTools([
        { command: process.execPath, args: [mcpServerPath] },
      ]);
      expect(Object.keys(tools)).toContain("calculer_echeance");
      await close();
    },
    20000,
  );
});
