import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

/** Statut d'un fil de conversation de l'agent. */
export type ThreadStatus = "regular" | "archived";

/** Fil de conversation persistant de l'agent, scopé cabinet (+ dossier optionnel). */
export interface AgentThread {
  id: string;
  cabinet_id: string;
  case_id: string | null;
  title: string;
  status: ThreadStatus;
  pinned: boolean;
  created_at: string;
  updated_at: string;
}

/** Feedback utilisateur 👍👎 sur un message de l'agent (null = aucun). */
export type MessageFeedback = "positive" | "negative" | null;

/** Message d'un fil (content = JSON du message encodé, opaque côté store). */
export interface AgentThreadMessageRow {
  id: string;
  thread_id: string;
  parent_id: string | null;
  format: string;
  content: string;
  created_at: string;
  feedback: MessageFeedback;
}

export interface AgentThreadStoreApi {
  /** Fils d'un scope (cabinet + case_id, ou cabinet-wide quand case_id null), épinglés d'abord puis récents. */
  listThreads(args: { cabinet_id: string; case_id: string | null }): AgentThread[];
  /**
   * Crée un fil (idempotent). Titre par défaut 'Nouvelle conversation'.
   * Si l'id existe déjà dans CE cabinet → renvoie la ligne existante sans la modifier (retry client).
   * Si l'id appartient à un AUTRE cabinet → null (le handler répond 404).
   */
  createThread(args: { id: string; cabinet_id: string; case_id: string | null; title?: string }): AgentThread | null;
  /** Métadonnées d'un fil — null si introuvable ou d'un autre cabinet. */
  getThread(args: { id: string; cabinet_id: string }): AgentThread | null;
  /** Met à jour titre/statut/épingle d'un fil — null si introuvable ou d'un autre cabinet. */
  updateThread(args: {
    id: string;
    cabinet_id: string;
    title?: string;
    status?: ThreadStatus;
    pinned?: boolean;
  }): AgentThread | null;
  /** Supprime un fil et ses messages (cascade). No-op si introuvable / autre cabinet. */
  deleteThread(args: { id: string; cabinet_id: string }): void;
  /** Messages d'un fil (ordre d'insertion — rowid ASC). Vide si le fil n'appartient pas au cabinet. */
  listMessages(args: { thread_id: string; cabinet_id: string }): AgentThreadMessageRow[];
  /** Ajoute un message au fil et touche thread.updated_at. No-op si le fil n'appartient pas au cabinet. */
  appendMessage(args: {
    thread_id: string;
    cabinet_id: string;
    id: string;
    parent_id: string | null;
    format: string;
    content: string;
  }): void;
  /**
   * Pose ou efface le feedback 👍👎 d'un message. true = ligne mise à jour ;
   * false = fil d'un autre cabinet ou message inconnu (rien modifié).
   */
  setMessageFeedback(args: {
    thread_id: string;
    cabinet_id: string;
    message_id: string;
    feedback: MessageFeedback;
  }): boolean;
}

interface AgentThreadRow {
  id: string;
  cabinet_id: string;
  case_id: string | null;
  title: string;
  status: string;
  pinned: number;
  created_at: string;
  updated_at: string;
}

function normalizeStatus(raw: string): ThreadStatus {
  return raw === "archived" ? "archived" : "regular";
}

function toThread(row: AgentThreadRow): AgentThread {
  return {
    id: row.id,
    cabinet_id: row.cabinet_id,
    case_id: row.case_id,
    title: row.title,
    status: normalizeStatus(row.status),
    pinned: row.pinned === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export class AgentThreadStore implements AgentThreadStoreApi {
  constructor(private readonly db: DatabaseType) {}

  listThreads(args: { cabinet_id: string; case_id: string | null }): AgentThread[] {
    // Scope strict : cabinet_id + (case_id = ? quand fourni, sinon case_id IS NULL).
    // Épinglés d'abord (pinned DESC), puis les plus récents (updated_at DESC).
    const sql =
      args.case_id === null
        ? `SELECT id, cabinet_id, case_id, title, status, pinned, created_at, updated_at
           FROM agent_thread
           WHERE cabinet_id = ? AND case_id IS NULL
           ORDER BY pinned DESC, updated_at DESC, id DESC`
        : `SELECT id, cabinet_id, case_id, title, status, pinned, created_at, updated_at
           FROM agent_thread
           WHERE cabinet_id = ? AND case_id = ?
           ORDER BY pinned DESC, updated_at DESC, id DESC`;
    const params = args.case_id === null ? [args.cabinet_id] : [args.cabinet_id, args.case_id];
    const rows = this.db.prepare(sql).all(...params) as AgentThreadRow[];
    return rows.map(toThread);
  }

  createThread(args: { id: string; cabinet_id: string; case_id: string | null; title?: string }): AgentThread | null {
    const now = new Date().toISOString();
    const title = args.title ?? "Nouvelle conversation";
    const case_id = args.case_id ?? null;
    // Idempotent : le client (assistant-ui) peut rejouer initialize() avec le même id après un
    // timeout — un INSERT brut lèverait UNIQUE → 500 → fil cassé en permanence côté client.
    this.db
      .prepare(
        `INSERT INTO agent_thread (id, cabinet_id, case_id, title, status, pinned, created_at, updated_at)
         VALUES (?,?,?,?,'regular',0,?,?)
         ON CONFLICT(id) DO NOTHING`,
      )
      .run(args.id, args.cabinet_id, case_id, title, now, now);
    // SELECT scopé cabinet : ligne trouvée = insérée OU déjà possédée par ce cabinet (on la renvoie
    // telle quelle, sans réinitialiser titre/case_id) ; null = l'id appartient à un autre cabinet.
    return this.getThread({ id: args.id, cabinet_id: args.cabinet_id });
  }

  getThread(args: { id: string; cabinet_id: string }): AgentThread | null {
    const row = this.db
      .prepare(
        `SELECT id, cabinet_id, case_id, title, status, pinned, created_at, updated_at
         FROM agent_thread WHERE id = ? AND cabinet_id = ?`,
      )
      .get(args.id, args.cabinet_id) as AgentThreadRow | undefined;
    return row ? toThread(row) : null;
  }

  updateThread(args: {
    id: string;
    cabinet_id: string;
    title?: string;
    status?: ThreadStatus;
    pinned?: boolean;
  }): AgentThread | null {
    const sets: string[] = [];
    const params: Array<string | number> = [];
    if (args.title !== undefined) {
      sets.push("title = ?");
      params.push(args.title);
    }
    if (args.status !== undefined) {
      sets.push("status = ?");
      params.push(args.status);
    }
    if (args.pinned !== undefined) {
      sets.push("pinned = ?");
      params.push(args.pinned ? 1 : 0);
    }
    if (sets.length > 0) {
      sets.push("updated_at = ?");
      params.push(new Date().toISOString());
      params.push(args.id, args.cabinet_id);
      this.db
        .prepare(`UPDATE agent_thread SET ${sets.join(", ")} WHERE id = ? AND cabinet_id = ?`)
        .run(...params);
    }
    return this.getThread({ id: args.id, cabinet_id: args.cabinet_id });
  }

  deleteThread(args: { id: string; cabinet_id: string }): void {
    // Vérifie l'appartenance au cabinet avant toute suppression (isolation).
    const owned = this.db
      .prepare("SELECT 1 FROM agent_thread WHERE id = ? AND cabinet_id = ?")
      .get(args.id, args.cabinet_id);
    if (!owned) return;
    // Suppression atomique : messages + artefacts de compaction (résumé + vecteurs,
    // clés par thread_id) + la ligne de fil. Sinon le résumé/les vecteurs restent orphelins.
    const tx = this.db.transaction(() => {
      this.db.prepare("DELETE FROM agent_thread_message WHERE thread_id = ?").run(args.id);
      this.db.prepare("DELETE FROM agent_thread_summary WHERE thread_id = ?").run(args.id);
      this.db.prepare("DELETE FROM agent_thread_message_vector WHERE thread_id = ?").run(args.id);
      this.db.prepare("DELETE FROM agent_thread WHERE id = ? AND cabinet_id = ?").run(args.id, args.cabinet_id);
    });
    tx();
  }

  listMessages(args: { thread_id: string; cabinet_id: string }): AgentThreadMessageRow[] {
    // JOIN sur agent_thread pour n'exposer les messages que si le fil appartient au cabinet.
    // ORDER BY rowid = ordre d'insertion strict : created_at (ISO ms) peut être identique pour
    // le couple user/assistant d'un même run, et les ids aléatoires trieraient l'enfant avant
    // son parent → le loader assistant-ui jetterait l'enfant (conversation tronquée au reload).
    const rows = this.db
      .prepare(
        `SELECT m.id, m.thread_id, m.parent_id, m.format, m.content, m.created_at, m.feedback
         FROM agent_thread_message m
         JOIN agent_thread t ON t.id = m.thread_id
         WHERE m.thread_id = ? AND t.cabinet_id = ?
         ORDER BY m.rowid ASC`,
      )
      .all(args.thread_id, args.cabinet_id) as AgentThreadMessageRow[];
    return rows;
  }

  appendMessage(args: {
    thread_id: string;
    cabinet_id: string;
    id: string;
    parent_id: string | null;
    format: string;
    content: string;
  }): void {
    // Vérifie l'appartenance du fil au cabinet avant d'écrire (isolation).
    const owned = this.db
      .prepare("SELECT 1 FROM agent_thread WHERE id = ? AND cabinet_id = ?")
      .get(args.thread_id, args.cabinet_id);
    if (!owned) return;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO agent_thread_message (id, thread_id, parent_id, format, content, created_at)
         VALUES (?,?,?,?,?,?)
         ON CONFLICT(id) DO NOTHING`,
      )
      .run(args.id, args.thread_id, args.parent_id, args.format, args.content, now);
    this.db
      .prepare("UPDATE agent_thread SET updated_at = ? WHERE id = ? AND cabinet_id = ?")
      .run(now, args.thread_id, args.cabinet_id);
  }

  setMessageFeedback(args: {
    thread_id: string;
    cabinet_id: string;
    message_id: string;
    feedback: MessageFeedback;
  }): boolean {
    // Vérifie l'appartenance du fil au cabinet avant d'écrire (isolation).
    const owned = this.db
      .prepare("SELECT 1 FROM agent_thread WHERE id = ? AND cabinet_id = ?")
      .get(args.thread_id, args.cabinet_id);
    if (!owned) return false;
    const result = this.db
      .prepare("UPDATE agent_thread_message SET feedback = ? WHERE id = ? AND thread_id = ?")
      .run(args.feedback, args.message_id, args.thread_id);
    return result.changes > 0;
  }
}
