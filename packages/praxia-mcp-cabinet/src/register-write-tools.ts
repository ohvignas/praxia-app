import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getAffaire } from "@praxia/cabinet-data";
import { jsonResult, withWriteDb } from "./helpers.js";

export function registerCabinetWriteTools(server: McpServer): void {
  server.registerTool(
    "link_email_to_client",
    {
      description: "Lie un fil email à un client (ou délie si clientId null).",
      inputSchema: {
        threadId: z.string(),
        clientId: z.string().nullable(),
      },
    },
    ({ threadId, clientId }) =>
      withWriteDb((db, cabinetId) => {
        const thread = db
          .prepare(
            `SELECT t.id, t.account_id, t.case_id
             FROM mail_thread t JOIN mail_account a ON a.id = t.account_id
             WHERE t.id = ? AND a.cabinet_id = ?`,
          )
          .get(threadId, cabinetId) as
          | { id: string; account_id: string; case_id: string | null }
          | undefined;
        if (!thread) throw new Error("Fil introuvable.");
        if (clientId !== null) {
          const client = db
            .prepare("SELECT id FROM client WHERE id = ? AND cabinet_id = ?")
            .get(clientId, cabinetId);
          if (!client) throw new Error("Client introuvable.");
          if (thread.case_id) {
            const linked = getAffaire(db, { cabinetId, affaireId: thread.case_id });
            if (linked?.affaire.clientId && linked.affaire.clientId !== clientId) {
              db.prepare("UPDATE mail_thread SET case_id = NULL WHERE id = ? AND account_id = ?").run(
                threadId,
                thread.account_id,
              );
            }
          }
        } else if (thread.case_id) {
          db.prepare("UPDATE mail_thread SET case_id = NULL WHERE id = ? AND account_id = ?").run(
            threadId,
            thread.account_id,
          );
        }
        db.prepare("UPDATE mail_thread SET client_id = ? WHERE id = ? AND account_id = ?").run(
          clientId,
          threadId,
          thread.account_id,
        );
        return jsonResult({ ok: true });
      }),
  );

  server.registerTool(
    "link_email_to_affaire",
    {
      description: "Lie un fil à une affaire (sync client_id depuis l'affaire).",
      inputSchema: {
        threadId: z.string(),
        affaireId: z.string().nullable(),
      },
    },
    ({ threadId, affaireId }) =>
      withWriteDb((db, cabinetId) => {
        const thread = db
          .prepare(
            `SELECT t.id, t.account_id, t.client_id
             FROM mail_thread t JOIN mail_account a ON a.id = t.account_id
             WHERE t.id = ? AND a.cabinet_id = ?`,
          )
          .get(threadId, cabinetId) as
          | { id: string; account_id: string; client_id: string | null }
          | undefined;
        if (!thread) throw new Error("Fil introuvable.");
        if (affaireId !== null) {
          const affaire = getAffaire(db, { cabinetId, affaireId });
          if (!affaire) throw new Error("Affaire introuvable.");
          if (
            thread.client_id &&
            affaire.affaire.clientId &&
            thread.client_id !== affaire.affaire.clientId
          ) {
            throw new Error("Ce dossier appartient à un autre client.");
          }
          if (!thread.client_id && affaire.affaire.clientId) {
            db.prepare("UPDATE mail_thread SET client_id = ? WHERE id = ? AND account_id = ?").run(
              affaire.affaire.clientId,
              threadId,
              thread.account_id,
            );
          }
        }
        db.prepare("UPDATE mail_thread SET case_id = ? WHERE id = ? AND account_id = ?").run(
          affaireId,
          threadId,
          thread.account_id,
        );
        return jsonResult({ ok: true });
      }),
  );

  server.registerTool(
    "unlink_email",
    {
      description: "Délie client et/ou affaire d'un fil email.",
      inputSchema: {
        threadId: z.string(),
        clearClient: z.boolean().optional(),
        clearAffaire: z.boolean().optional(),
      },
    },
    ({ threadId, clearClient, clearAffaire }) =>
      withWriteDb((db, cabinetId) => {
        const thread = db
          .prepare(
            `SELECT t.id, t.account_id FROM mail_thread t
             JOIN mail_account a ON a.id = t.account_id
             WHERE t.id = ? AND a.cabinet_id = ?`,
          )
          .get(threadId, cabinetId) as { id: string; account_id: string } | undefined;
        if (!thread) throw new Error("Fil introuvable.");
        if (clearClient) {
          db.prepare(
            "UPDATE mail_thread SET client_id = NULL, case_id = NULL WHERE id = ? AND account_id = ?",
          ).run(threadId, thread.account_id);
        } else if (clearAffaire) {
          db.prepare("UPDATE mail_thread SET case_id = NULL WHERE id = ? AND account_id = ?").run(
            threadId,
            thread.account_id,
          );
        }
        return jsonResult({ ok: true });
      }),
  );
}
