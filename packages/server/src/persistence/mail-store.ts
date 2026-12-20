import { randomUUID } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { resolveAutoLinkClientId } from "../email/auto-link-client.js";

export type MailProviderKind = "imap" | "microsoft" | "gmail";
export type MailAccountStatus = "connected" | "needs_reauth" | "error";

export interface MailAccount {
  id: string;
  cabinet_id: string;
  provider: MailProviderKind;
  email: string;
  display_name: string | null;
  status: MailAccountStatus;
  sync_cursor: string | null;
  created_at: string;
}

export interface MailFolder {
  id: string; account_id: string; remote_id: string; name: string;
  role: string; unread_count: number; message_count: number;
}

export interface MailContact {
  name: string | null;
  email: string;
}

/** Extrait { name, email } d'une chaîne « Nom <email> » ou « email ». email="" si pas d'@. */
export function parseEmailAddress(raw: string): MailContact {
  const s = (raw ?? "").trim();
  const angle = s.match(/^(.*?)\s*<([^>]+)>\s*$/);
  if (angle) {
    const email = (angle[2] ?? "").trim();
    const name = (angle[1] ?? "").trim().replace(/^"|"$/g, "");
    return { name: name.length > 0 ? name : null, email: email.includes("@") ? email : "" };
  }
  return { name: null, email: s.includes("@") ? s : "" };
}

function safeParseStringArray(json: string | null): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export interface MailAttachmentMeta {
  id: string;
  message_id: string;
  remote_id: string;
  filename: string;
  mime: string;
  size: number;
  content_id: string | null;
  has_content: boolean;
}

export interface MailThread {
  id: string; account_id: string; folder_id: string; remote_id: string;
  subject: string; snippet: string | null; last_message_at: string;
  unread: boolean; has_attachments: boolean; case_id: string | null; client_id: string | null;
}
export interface MailMessage {
  id: string; thread_id: string; account_id: string; remote_id: string;
  from_name: string | null; from_addr: string; to_addrs: string[]; cc_addrs: string[];
  date: string; body_html: string | null; body_text: string | null; seen: boolean; created_at: string;
}

export class MailStore {
  constructor(private readonly db: DatabaseType) {}

  createAccount(input: {
    id?: string;
    cabinet_id: string;
    provider: MailProviderKind;
    email: string;
    display_name: string | null;
    auth_blob: string;
  }): MailAccount {
    const id = input.id ?? randomUUID();
    const created_at = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO mail_account (id, cabinet_id, provider, email, display_name, auth_blob, status, sync_cursor, is_seed, created_at) VALUES (?,?,?,?,?,?, 'connected', NULL, 0, ?)",
      )
      .run(id, input.cabinet_id, input.provider, input.email, input.display_name, input.auth_blob, created_at);
    return {
      id, cabinet_id: input.cabinet_id, provider: input.provider, email: input.email,
      display_name: input.display_name, status: "connected", sync_cursor: null, created_at,
    };
  }

  listAccounts(args: { cabinet_id: string }): MailAccount[] {
    return this.db
      .prepare(
        "SELECT id, cabinet_id, provider, email, display_name, status, sync_cursor, created_at FROM mail_account WHERE cabinet_id = ? ORDER BY created_at ASC",
      )
      .all(args.cabinet_id) as MailAccount[];
  }

  getAccountAuth(args: { id: string; cabinet_id: string }): string | null {
    const row = this.db
      .prepare("SELECT auth_blob FROM mail_account WHERE id = ? AND cabinet_id = ?")
      .get(args.id, args.cabinet_id) as { auth_blob: string } | undefined;
    return row?.auth_blob ?? null;
  }

  updateAccountStatus(args: { id: string; cabinet_id: string; status: MailAccountStatus }): void {
    this.db
      .prepare("UPDATE mail_account SET status = ? WHERE id = ? AND cabinet_id = ?")
      .run(args.status, args.id, args.cabinet_id);
  }

  updateSyncCursor(args: { id: string; cabinet_id: string; cursor: string }): void {
    this.db
      .prepare("UPDATE mail_account SET sync_cursor = ? WHERE id = ? AND cabinet_id = ?")
      .run(args.cursor, args.id, args.cabinet_id);
  }

  // Déconnexion : supprime le compte ET tout son contenu local (cascade manuelle,
  // SQLite n'applique pas les FK par défaut). Confidentialité : on n'en garde rien.
  deleteAccount(args: { id: string; cabinet_id: string }): boolean {
    const acc = this.db.prepare("SELECT id FROM mail_account WHERE id = ? AND cabinet_id = ?").get(args.id, args.cabinet_id) as { id: string } | undefined;
    if (!acc) return false;
    this.db.prepare("DELETE FROM mail_attachment WHERE message_id IN (SELECT id FROM mail_message WHERE account_id = ?)").run(args.id);
    this.db.prepare("DELETE FROM mail_message WHERE account_id = ?").run(args.id);
    this.db.prepare("DELETE FROM mail_thread WHERE account_id = ?").run(args.id);
    this.db.prepare("DELETE FROM mail_folder WHERE account_id = ?").run(args.id);
    this.db.prepare("DELETE FROM mail_account WHERE id = ? AND cabinet_id = ?").run(args.id, args.cabinet_id);
    return true;
  }

  upsertFolder(input: { account_id: string; remote_id: string; name: string; role: string; unread_count: number }): MailFolder {
    const existing = this.db
      .prepare("SELECT id FROM mail_folder WHERE account_id = ? AND remote_id = ?")
      .get(input.account_id, input.remote_id) as { id: string } | undefined;
    if (existing) {
      this.db.prepare("UPDATE mail_folder SET name = ?, role = ?, unread_count = ? WHERE id = ?")
        .run(input.name, input.role, input.unread_count, existing.id);
      return { id: existing.id, ...input, message_count: 0 };
    }
    const id = randomUUID();
    this.db.prepare("INSERT INTO mail_folder (id, account_id, remote_id, name, role, unread_count) VALUES (?,?,?,?,?,?)")
      .run(id, input.account_id, input.remote_id, input.name, input.role, input.unread_count);
    return { id, ...input, message_count: 0 };
  }

  listFolders(args: { account_id: string }): MailFolder[] {
    return this.db.prepare(
      `SELECT f.id, f.account_id, f.remote_id, f.name, f.role, f.unread_count,
              (SELECT COUNT(*) FROM mail_thread t WHERE t.folder_id = f.id) AS message_count
       FROM mail_folder f WHERE f.account_id = ?`,
    ).all(args.account_id) as MailFolder[];
  }

  upsertThread(input: { account_id: string; folder_id: string; remote_id: string; subject: string; snippet: string | null; last_message_at: string; unread: boolean; has_attachments: boolean }): MailThread {
    const existing = this.db
      .prepare("SELECT id, case_id, client_id FROM mail_thread WHERE account_id = ? AND remote_id = ?")
      .get(input.account_id, input.remote_id) as { id: string; case_id: string | null; client_id: string | null } | undefined;
    if (existing) {
      this.db.prepare("UPDATE mail_thread SET folder_id=?, subject=?, snippet=?, last_message_at=?, unread=?, has_attachments=? WHERE id=?")
        .run(input.folder_id, input.subject, input.snippet, input.last_message_at, input.unread ? 1 : 0, input.has_attachments ? 1 : 0, existing.id);
      return { id: existing.id, case_id: existing.case_id, client_id: existing.client_id, ...input };
    }
    const id = randomUUID();
    this.db.prepare("INSERT INTO mail_thread (id, account_id, folder_id, remote_id, subject, snippet, last_message_at, unread, has_attachments, case_id, client_id) VALUES (?,?,?,?,?,?,?,?,?,NULL,NULL)")
      .run(id, input.account_id, input.folder_id, input.remote_id, input.subject, input.snippet, input.last_message_at, input.unread ? 1 : 0, input.has_attachments ? 1 : 0);
    return { id, case_id: null, client_id: null, ...input };
  }

  listThreads(args: { account_id: string; folder_id: string }): MailThread[] {
    const rows = this.db
      .prepare("SELECT id, account_id, folder_id, remote_id, subject, snippet, last_message_at, unread, has_attachments, case_id, client_id FROM mail_thread WHERE account_id = ? AND folder_id = ? ORDER BY last_message_at DESC")
      .all(args.account_id, args.folder_id) as Array<Omit<MailThread, "unread" | "has_attachments"> & { unread: number; has_attachments: number }>;
    return rows.map((r) => ({ ...r, unread: r.unread === 1, has_attachments: r.has_attachments === 1 }));
  }

  getThread(args: { id: string; cabinet_id: string }): MailThread | null {
    const r = this.db
      .prepare("SELECT t.id, t.account_id, t.folder_id, t.remote_id, t.subject, t.snippet, t.last_message_at, t.unread, t.has_attachments, t.case_id, t.client_id FROM mail_thread t JOIN mail_account a ON a.id = t.account_id WHERE t.id = ? AND a.cabinet_id = ?")
      .get(args.id, args.cabinet_id) as (Omit<MailThread, "unread" | "has_attachments"> & { unread: number; has_attachments: number }) | undefined;
    if (!r) return null;
    return { ...r, unread: r.unread === 1, has_attachments: r.has_attachments === 1 };
  }

  listThreadsByCase(args: { cabinet_id: string; case_id: string }): MailThread[] {
    const rows = this.db
      .prepare("SELECT t.id, t.account_id, t.folder_id, t.remote_id, t.subject, t.snippet, t.last_message_at, t.unread, t.has_attachments, t.case_id, t.client_id FROM mail_thread t JOIN mail_account a ON a.id = t.account_id WHERE a.cabinet_id = ? AND t.case_id = ? ORDER BY t.last_message_at DESC")
      .all(args.cabinet_id, args.case_id) as Array<Omit<MailThread, "unread" | "has_attachments"> & { unread: number; has_attachments: number }>;
    return rows.map((r) => ({ ...r, unread: r.unread === 1, has_attachments: r.has_attachments === 1 }));
  }

  listThreadsByClient(args: { cabinet_id: string; client_id: string }): MailThread[] {
    const rows = this.db
      .prepare("SELECT t.id, t.account_id, t.folder_id, t.remote_id, t.subject, t.snippet, t.last_message_at, t.unread, t.has_attachments, t.case_id, t.client_id FROM mail_thread t JOIN mail_account a ON a.id = t.account_id WHERE a.cabinet_id = ? AND t.client_id = ? ORDER BY t.last_message_at DESC")
      .all(args.cabinet_id, args.client_id) as Array<Omit<MailThread, "unread" | "has_attachments"> & { unread: number; has_attachments: number }>;
    return rows.map((r) => ({ ...r, unread: r.unread === 1, has_attachments: r.has_attachments === 1 }));
  }

  /** Recherche full-DB dans les threads d'un cabinet (sujet, extrait, expéditeur, corps).
   *  Isolation multi-cabinet garantie par le JOIN sur mail_account (cabinet_id).
   *  Le tri par date décroissante est fait en JS pour gérer les dates RFC822 legacy. */
  searchThreads(args: {
    cabinet_id: string;
    query: string;
    account_id?: string;
    unreadOnly?: boolean;
    case_id?: string;
    limit?: number;
  }): MailThread[] {
    const limit = Math.min(args.limit ?? 50, 200);

    const conds: string[] = ["a.cabinet_id = ?"];
    const params: unknown[] = [args.cabinet_id];

    // Multi-mots = ET entre termes : chaque terme doit matcher au moins un champ
    // (sujet, extrait, expéditeur, corps) — champs croisés autorisés (requêtes agent IA).
    const terms = args.query.trim().split(/\s+/).filter((t) => t.length > 0);
    for (const term of terms) {
      const like = `%${term.replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
      conds.push(`(
        t.subject LIKE ? ESCAPE '\\' OR t.snippet LIKE ? ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM mail_message m WHERE m.thread_id = t.id AND (
          m.from_addr LIKE ? ESCAPE '\\' OR m.from_name LIKE ? ESCAPE '\\' OR m.body_text LIKE ? ESCAPE '\\'))
      )`);
      params.push(like, like, like, like, like);
    }
    if (args.account_id) { conds.push("t.account_id = ?"); params.push(args.account_id); }
    if (args.unreadOnly) { conds.push("t.unread = 1"); }
    if (args.case_id) { conds.push("t.case_id = ?"); params.push(args.case_id); }

    const rows = this.db.prepare(
      `SELECT t.id, t.account_id, t.folder_id, t.remote_id, t.subject, t.snippet, t.last_message_at, t.unread, t.has_attachments, t.case_id, t.client_id
       FROM mail_thread t JOIN mail_account a ON a.id = t.account_id
       WHERE ${conds.join(" AND ")} LIMIT ?`,
    ).all(...params, limit) as Array<Omit<MailThread, "unread" | "has_attachments"> & { unread: number; has_attachments: number }>;

    // Tri JS par date décroissante (robuste aux formats RFC822 et ISO 8601)
    const ts = (s: string): number => { const t = Date.parse(s); return Number.isNaN(t) ? 0 : t; };
    return rows
      .map((r) => ({ ...r, unread: r.unread === 1, has_attachments: r.has_attachments === 1 }))
      .sort((a, b) => ts(b.last_message_at) - ts(a.last_message_at));
  }

  setThreadHasAttachments(args: { id: string; value: boolean }): void {
    this.db.prepare("UPDATE mail_thread SET has_attachments = ? WHERE id = ?").run(args.value ? 1 : 0, args.id);
  }

  markThreadSeen(args: { id: string; account_id: string }): void {
    this.db.prepare("UPDATE mail_thread SET unread = 0 WHERE id = ? AND account_id = ?").run(args.id, args.account_id);
    this.db.prepare("UPDATE mail_message SET seen = 1 WHERE thread_id = ? AND account_id = ?").run(args.id, args.account_id);
  }

  linkThreadToCase(args: { id: string; account_id: string; case_id: string | null }): void {
    this.db.prepare("UPDATE mail_thread SET case_id = ? WHERE id = ? AND account_id = ?").run(args.case_id, args.id, args.account_id);
  }

  linkThreadToClient(args: { id: string; account_id: string; client_id: string }): void {
    this.db
      .prepare("UPDATE mail_thread SET client_id = ? WHERE id = ? AND account_id = ?")
      .run(args.client_id, args.id, args.account_id);
  }

  resolveAutoLinkClientId(args: { cabinet_id: string; from_addr: string }): string | null {
    return resolveAutoLinkClientId(this.db, args);
  }

  upsertMessage(input: { thread_id: string; account_id: string; remote_id: string; from_name: string | null; from_addr: string; to_addrs: string[]; cc_addrs: string[]; date: string; body_html: string | null; body_text: string | null; seen: boolean }): MailMessage {
    const existing = this.db
      .prepare("SELECT id, created_at FROM mail_message WHERE thread_id = ? AND remote_id = ?")
      .get(input.thread_id, input.remote_id) as { id: string; created_at: string } | undefined;
    const to_json = JSON.stringify(input.to_addrs);
    const cc_json = JSON.stringify(input.cc_addrs);
    if (existing) {
      this.db.prepare("UPDATE mail_message SET from_name=?, from_addr=?, to_addrs=?, cc_addrs=?, date=?, body_html=?, body_text=?, seen=? WHERE id=?")
        .run(input.from_name, input.from_addr, to_json, cc_json, input.date, input.body_html, input.body_text, input.seen ? 1 : 0, existing.id);
      return { id: existing.id, created_at: existing.created_at, ...input };
    }
    const id = randomUUID();
    const created_at = new Date().toISOString();
    this.db.prepare("INSERT INTO mail_message (id, thread_id, account_id, remote_id, from_name, from_addr, to_addrs, cc_addrs, date, body_html, body_text, seen, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, input.thread_id, input.account_id, input.remote_id, input.from_name, input.from_addr, to_json, cc_json, input.date, input.body_html, input.body_text, input.seen ? 1 : 0, created_at);
    return { id, created_at, ...input };
  }

  listMessages(args: { thread_id: string; account_id: string }): MailMessage[] {
    const rows = this.db
      .prepare("SELECT id, thread_id, account_id, remote_id, from_name, from_addr, to_addrs, cc_addrs, date, body_html, body_text, seen, created_at FROM mail_message WHERE thread_id = ? AND account_id = ? ORDER BY date ASC")
      .all(args.thread_id, args.account_id) as Array<Omit<MailMessage, "to_addrs" | "cc_addrs" | "seen"> & { to_addrs: string; cc_addrs: string; seen: number }>;
    return rows.map((r) => ({ ...r, to_addrs: JSON.parse(r.to_addrs) as string[], cc_addrs: JSON.parse(r.cc_addrs || "[]") as string[], seen: r.seen === 1 }));
  }

  upsertAttachment(input: { message_id: string; remote_id: string; filename: string; mime: string; size: number }): MailAttachmentMeta {
    const existing = this.db
      .prepare("SELECT id, content IS NOT NULL AS has_content FROM mail_attachment WHERE message_id = ? AND remote_id = ?")
      .get(input.message_id, input.remote_id) as { id: string; has_content: number } | undefined;
    if (existing) {
      this.db.prepare("UPDATE mail_attachment SET filename = ?, mime = ?, size = ? WHERE id = ?")
        .run(input.filename, input.mime, input.size, existing.id);
      return { id: existing.id, ...input, content_id: null, has_content: existing.has_content === 1 };
    }
    const id = randomUUID();
    this.db.prepare("INSERT INTO mail_attachment (id, message_id, remote_id, filename, mime, size) VALUES (?,?,?,?,?,?)")
      .run(id, input.message_id, input.remote_id, input.filename, input.mime, input.size);
    return { id, ...input, content_id: null, has_content: false };
  }

  // Pas de scope cabinet ici : l'appelant DOIT avoir validé la propriété du message (via getThread/getAttachment cabinet-scopés).
  listAttachments(args: { message_id: string }): MailAttachmentMeta[] {
    const rows = this.db
      .prepare("SELECT id, message_id, remote_id, filename, mime, size, content_id, content IS NOT NULL AS has_content FROM mail_attachment WHERE message_id = ? ORDER BY rowid ASC")
      .all(args.message_id) as Array<Omit<MailAttachmentMeta, "has_content"> & { has_content: number }>;
    return rows.map((r) => ({ ...r, content_id: r.content_id ?? null, has_content: r.has_content === 1 }));
  }

  getAttachment(args: { id: string; cabinet_id: string }): (MailAttachmentMeta & { content: Buffer | null; account_id: string; message_remote_id: string }) | null {
    const r = this.db.prepare(
      `SELECT att.id, att.message_id, att.remote_id, att.filename, att.mime, att.size,
              att.content IS NOT NULL AS has_content, att.content,
              m.account_id, m.remote_id AS message_remote_id
       FROM mail_attachment att
       JOIN mail_message m ON m.id = att.message_id
       JOIN mail_account a ON a.id = m.account_id
       WHERE att.id = ? AND a.cabinet_id = ?`,
    ).get(args.id, args.cabinet_id) as (Omit<MailAttachmentMeta, "has_content"> & { has_content: number; content: Buffer | null; account_id: string; message_remote_id: string }) | undefined;
    if (!r) return null;
    return { ...r, has_content: r.has_content === 1 };
  }

  setAttachmentContent(args: { id: string; content: Buffer }): void {
    const MAX_ATTACHMENT_CONTENT_BYTES = 50 * 1024 * 1024; // cohérent avec le cap d'upload des pièces
    if (args.content.length > MAX_ATTACHMENT_CONTENT_BYTES) {
      throw new Error("Pièce jointe trop volumineuse pour le cache local (max 50 Mo).");
    }
    this.db.prepare("UPDATE mail_attachment SET content = ? WHERE id = ?").run(args.content, args.id);
  }

  listContacts(args: { cabinet_id: string }): MailContact[] {
    const rows = this.db.prepare(
      `SELECT m.from_name, m.from_addr, m.to_addrs, m.cc_addrs
       FROM mail_message m
       JOIN mail_account a ON a.id = m.account_id
       WHERE a.cabinet_id = ?`,
    ).all(args.cabinet_id) as Array<{ from_name: string | null; from_addr: string; to_addrs: string; cc_addrs: string | null }>;
    const byEmail = new Map<string, MailContact>();
    const add = (rawName: string | null, raw: string): void => {
      const parsed = parseEmailAddress(raw);
      if (!parsed.email) return;
      const key = parsed.email.toLowerCase();
      const name = (rawName?.trim() || parsed.name) ?? null;
      const existing = byEmail.get(key);
      if (!existing) byEmail.set(key, { name, email: parsed.email });
      else if (!existing.name && name) existing.name = name;
    };
    for (const r of rows) {
      add(r.from_name, r.from_addr);
      for (const e of safeParseStringArray(r.to_addrs)) add(null, e);
      for (const e of safeParseStringArray(r.cc_addrs)) add(null, e);
    }
    return [...byEmail.values()];
  }
}
