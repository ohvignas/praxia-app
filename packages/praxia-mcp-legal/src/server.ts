import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { computeDeadline } from "./deadline.js";

/**
 * Serveur MCP local Praxia — outils juridiques déterministes.
 * Transport stdio : ce fichier EST l'entrée du processus (lancé par le client MCP).
 */
const server = new McpServer({ name: "praxia-mcp-legal", version: "0.1.0" });

server.registerTool(
  "calculer_echeance",
  {
    description:
      "Calcule une échéance procédurale : à partir d'une date de départ (ISO YYYY-MM-DD) et " +
      "d'un nombre de jours calendaires, renvoie la date d'échéance (ISO) et son libellé en français.",
    inputSchema: {
      point_de_depart: z.string().describe("Date de départ au format ISO YYYY-MM-DD"),
      delai_jours: z.number().int().describe("Nombre de jours calendaires à ajouter"),
    },
  },
  ({ point_de_depart, delai_jours }) => {
    const result = computeDeadline(point_de_depart, delai_jours);
    return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
  },
);

await server.connect(new StdioServerTransport());
