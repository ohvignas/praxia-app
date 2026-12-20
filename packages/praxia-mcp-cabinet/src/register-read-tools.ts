import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getAffaire,
  getClient,
  listAffairePieces,
  listEmailsByAffaire,
  listEmailsByClient,
  listEmailAttachments,
  readEmailThread,
  searchAffaires,
  searchClients,
  searchEmails,
} from "@praxia/cabinet-data";
import { jsonResult, withReadDb } from "./helpers.js";

const limitSchema = z.number().int().min(1).max(200).optional();

export function registerCabinetReadTools(server: McpServer): void {
  server.registerTool(
    "search_clients",
    {
      description: "Recherche de clients par nom ou email.",
      inputSchema: { query: z.string(), limit: limitSchema },
    },
    ({ query, limit }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(searchClients(db, { cabinetId, query, limit: limit ?? 10 })),
      ),
  );

  server.registerTool(
    "get_client",
    {
      description: "Détail d'un client avec la liste de ses affaires.",
      inputSchema: { clientId: z.string() },
    },
    ({ clientId }) =>
      withReadDb((db, cabinetId) => jsonResult(getClient(db, { cabinetId, clientId }))),
  );

  server.registerTool(
    "search_affaires",
    {
      description: "Recherche d'affaires par référence, matière ou nom client.",
      inputSchema: { query: z.string(), limit: limitSchema },
    },
    ({ query, limit }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(searchAffaires(db, { cabinetId, query, limit: limit ?? 10 })),
      ),
  );

  server.registerTool(
    "chercher_dossier",
    {
      description:
        "Alias agent : recherche d'affaires (dossiers) par référence, matière ou nom client.",
      inputSchema: { query: z.string(), limit: limitSchema },
    },
    ({ query, limit }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(searchAffaires(db, { cabinetId, query, limit: limit ?? 10 })),
      ),
  );

  server.registerTool(
    "get_affaire",
    {
      description: "Détail d'une affaire avec le client parent.",
      inputSchema: { affaireId: z.string() },
    },
    ({ affaireId }) =>
      withReadDb((db, cabinetId) => jsonResult(getAffaire(db, { cabinetId, affaireId }))),
  );

  server.registerTool(
    "list_affaire_pieces",
    {
      description: "Métadonnées des pièces d'une affaire (sans contenu RAG).",
      inputSchema: { affaireId: z.string() },
    },
    ({ affaireId }) =>
      withReadDb((db, cabinetId, dataDir) =>
        jsonResult(listAffairePieces(db, { dataDir, cabinetId, affaireId })),
      ),
  );

  server.registerTool(
    "list_client_emails",
    {
      description: "Fils email liés à un client.",
      inputSchema: { clientId: z.string() },
    },
    ({ clientId }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(listEmailsByClient(db, { cabinetId, clientId })),
      ),
  );

  server.registerTool(
    "list_affaire_emails",
    {
      description: "Fils email liés à une affaire.",
      inputSchema: { affaireId: z.string() },
    },
    ({ affaireId }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(listEmailsByAffaire(db, { cabinetId, affaireId })),
      ),
  );

  server.registerTool(
    "search_emails",
    {
      description: "Recherche de fils email (sujet, expéditeur, corps).",
      inputSchema: {
        query: z.string(),
        clientId: z.string().optional(),
        affaireId: z.string().optional(),
        unreadOnly: z.boolean().optional(),
        limit: limitSchema,
      },
    },
    ({ query, clientId, affaireId, unreadOnly, limit }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(
          searchEmails(db, {
            cabinetId,
            query,
            ...(clientId !== undefined ? { clientId } : {}),
            ...(affaireId !== undefined ? { affaireId } : {}),
            ...(unreadOnly !== undefined ? { unreadOnly } : {}),
            limit: limit ?? 50,
          }),
        ),
      ),
  );

  server.registerTool(
    "chercher_emails",
    {
      description: "Alias agent : recherche dans les emails du cabinet.",
      inputSchema: {
        query: z.string(),
        clientId: z.string().optional(),
        affaireId: z.string().optional(),
        unreadOnly: z.boolean().optional(),
        limit: limitSchema,
      },
    },
    ({ query, clientId, affaireId, unreadOnly, limit }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(
          searchEmails(db, {
            cabinetId,
            query,
            ...(clientId !== undefined ? { clientId } : {}),
            ...(affaireId !== undefined ? { affaireId } : {}),
            ...(unreadOnly !== undefined ? { unreadOnly } : {}),
            limit: limit ?? 50,
          }),
        ),
      ),
  );

  server.registerTool(
    "read_email_thread",
    {
      description: "Messages d'un fil (corps tronqués à 4000 caractères).",
      inputSchema: { threadId: z.string() },
    },
    ({ threadId }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(readEmailThread(db, { cabinetId, threadId })),
      ),
  );

  server.registerTool(
    "lire_fil_email",
    {
      description: "Alias agent : lit un fil email complet.",
      inputSchema: { threadId: z.string() },
    },
    ({ threadId }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(readEmailThread(db, { cabinetId, threadId })),
      ),
  );

  server.registerTool(
    "list_email_attachments",
    {
      description: "Pièces jointes d'un fil (métadonnées, sans blob).",
      inputSchema: { threadId: z.string() },
    },
    ({ threadId }) =>
      withReadDb((db, cabinetId) =>
        jsonResult(listEmailAttachments(db, { cabinetId, threadId })),
      ),
  );
}
