import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";

export const EMAIL_BODY_TRUNCATE = 4000;

export interface EmailThreadSummary {
  id: string;
  accountId: string;
  folderId: string;
  subject: string;
  snippet: string | null;
  lastMessageAt: string;
  unread: boolean;
  hasAttachments: boolean;
  clientId: string | null;
  caseId: string | null;
}

export interface EmailMessage {
  id: string;
  fromName: string | null;
  fromAddr: string;
  toAddrs: string[];
  ccAddrs: string[];
  date: string;
  bodyHtml: string | null;
  bodyText: string | null;
  seen: boolean;
}

export interface EmailAttachmentMeta {
  id: string;
  messageId: string;
  filename: string;
  mime: string;
  size: number;
  contentId: string | null;
  hasContent: boolean;
}

interface ThreadRow {
  id: string;
  account_id: string;
  folder_id: string;
  remote_id: string;
  subject: string;
  snippet: string | null;
  last_message_at: string;
  unread: number;
  has_attachments: number;
  client_id: string | null;
  case_id: string | null;
}

function toThread(row: ThreadRow): EmailThreadSummary {
  return {
    id: row.id,
    accountId: row.account_id,
    folderId: row.folder_id,
    subject: row.subject,
    snippet: row.snippet,
    lastMessageAt: row.last_message_at,
    unread: row.unread === 1,
    hasAttachments: row.has_attachments === 1,
    clientId: row.client_id,
    caseId: row.case_id,
  };
}

function escapeLike(term: string): string {
  return term.replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function truncateBody(text: string | null): string | null {
  if (text === null) return null;
  if (text.length <= EMAIL_BODY_TRUNCATE) return text;
  return `${text.slice(0, EMAIL_BODY_TRUNCATE)}…`;
}

function parseThreadRows(
  rows: Array<Omit<ThreadRow, never>>,
): EmailThreadSummary[] {
  const ts = (s: string): number => {
    const t = Date.parse(s);
    return Number.isNaN(t) ? 0 : t;
  };
  return rows
    .map(toThread)
    .sort((a, b) => ts(b.lastMessageAt) - ts(a.lastMessageAt));
}

export function searchEmails(
  db: DatabaseType,
  args: {
    cabinetId: string;
    query: string;
    accountId?: string;
    unreadOnly?: boolean;
    clientId?: string;
    affaireId?: string;
    limit?: number;
  },
): EmailThreadSummary[] {
  const limit = Math.min(args.limit ?? 50, 200);
  const conds: string[] = ["a.cabinet_id = ?"];
  const params: unknown[] = [args.cabinetId];

  const terms = args.query.trim().split(/\s+/).filter((t) => t.length > 0);
  for (const term of terms) {
    const like = `%${escapeLike(term)}%`;
    conds.push(`(
      t.subject LIKE ? ESCAPE '\\' OR t.snippet LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM mail_message m WHERE m.thread_id = t.id AND (
        m.from_addr LIKE ? ESCAPE '\\' OR m.from_name LIKE ? ESCAPE '\\' OR m.body_text LIKE ? ESCAPE '\\'))
    )`);
    params.push(like, like, like, like, like);
  }
  if (args.accountId) {
    conds.push("t.account_id = ?");
    params.push(args.accountId);
  }
  if (args.unreadOnly) conds.push("t.unread = 1");
  if (args.clientId) {
    conds.push("t.client_id = ?");
    params.push(args.clientId);
  }
  if (args.affaireId) {
    conds.push("t.case_id = ?");
    params.push(args.affaireId);
  }

  const rows = db
    .prepare(
      `SELECT t.id, t.account_id, t.folder_id, t.remote_id, t.subject, t.snippet,
              t.last_message_at, t.unread, t.has_attachments, t.client_id, t.case_id
       FROM mail_thread t JOIN mail_account a ON a.id = t.account_id
       WHERE ${conds.join(" AND ")} LIMIT ?`,
    )
    .all(...params, limit) as ThreadRow[];

  return parseThreadRows(rows);
}

export function listEmailsByClient(
  db: DatabaseType,
  args: { cabinetId: string; clientId: string },
): EmailThreadSummary[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.account_id, t.folder_id, t.remote_id, t.subject, t.snippet,
              t.last_message_at, t.unread, t.has_attachments, t.client_id, t.case_id
       FROM mail_thread t JOIN mail_account a ON a.id = t.account_id
       WHERE a.cabinet_id = ? AND t.client_id = ?
       ORDER BY t.last_message_at DESC`,
    )
    .all(args.cabinetId, args.clientId) as ThreadRow[];
  return parseThreadRows(rows);
}

export function listEmailsByAffaire(
  db: DatabaseType,
  args: { cabinetId: string; affaireId: string },
): EmailThreadSummary[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.account_id, t.folder_id, t.remote_id, t.subject, t.snippet,
              t.last_message_at, t.unread, t.has_attachments, t.client_id, t.case_id
       FROM mail_thread t JOIN mail_account a ON a.id = t.account_id
       WHERE a.cabinet_id = ? AND t.case_id = ?
       ORDER BY t.last_message_at DESC`,
    )
    .all(args.cabinetId, args.affaireId) as ThreadRow[];
  return parseThreadRows(rows);
}

export function readEmailThread(
  db: DatabaseType,
  args: { cabinetId: string; threadId: string },
): { thread: EmailThreadSummary; messages: EmailMessage[] } | null {
  const threadRow = db
    .prepare(
      `SELECT t.id, t.account_id, t.folder_id, t.remote_id, t.subject, t.snippet,
              t.last_message_at, t.unread, t.has_attachments, t.client_id, t.case_id
       FROM mail_thread t JOIN mail_account a ON a.id = t.account_id
       WHERE t.id = ? AND a.cabinet_id = ?`,
    )
    .get(args.threadId, args.cabinetId) as ThreadRow | undefined;
  if (!threadRow) return null;

  const msgRows = db
    .prepare(
      `SELECT id, from_name, from_addr, to_addrs, cc_addrs, date, body_html, body_text, seen
       FROM mail_message
       WHERE thread_id = ? AND account_id = ?
       ORDER BY date ASC`,
    )
    .all(threadRow.id, threadRow.account_id) as Array<{
      id: string;
      from_name: string | null;
      from_addr: string;
      to_addrs: string;
      cc_addrs: string;
      date: string;
      body_html: string | null;
      body_text: string | null;
      seen: number;
    }>;

  const messages: EmailMessage[] = msgRows.map((r) => ({
    id: r.id,
    fromName: r.from_name,
    fromAddr: r.from_addr,
    toAddrs: JSON.parse(r.to_addrs) as string[],
    ccAddrs: JSON.parse(r.cc_addrs || "[]") as string[],
    date: r.date,
    bodyHtml: truncateBody(r.body_html),
    bodyText: truncateBody(r.body_text),
    seen: r.seen === 1,
  }));

  return { thread: toThread(threadRow), messages };
}

export function listEmailAttachments(
  db: DatabaseType,
  args: { cabinetId: string; threadId: string },
): EmailAttachmentMeta[] {
  const thread = db
    .prepare(
      `SELECT t.id, t.account_id
       FROM mail_thread t JOIN mail_account a ON a.id = t.account_id
       WHERE t.id = ? AND a.cabinet_id = ?`,
    )
    .get(args.threadId, args.cabinetId) as { id: string; account_id: string } | undefined;
  if (!thread) return [];

  const rows = db
    .prepare(
      `SELECT att.id, att.message_id, att.filename, att.mime, att.size, att.content_id,
              att.content IS NOT NULL AS has_content
       FROM mail_attachment att
       JOIN mail_message m ON m.id = att.message_id
       WHERE m.thread_id = ? AND m.account_id = ?
       ORDER BY m.date ASC, att.rowid ASC`,
    )
    .all(thread.id, thread.account_id) as Array<{
      id: string;
      message_id: string;
      filename: string;
      mime: string;
      size: number;
      content_id: string | null;
      has_content: number;
    }>;

  return rows.map((r) => ({
    id: r.id,
    messageId: r.message_id,
    filename: r.filename,
    mime: r.mime,
    size: r.size,
    contentId: r.content_id,
    hasContent: r.has_content === 1,
  }));
}
