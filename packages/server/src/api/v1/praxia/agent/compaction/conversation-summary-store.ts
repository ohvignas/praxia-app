import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { float32ToBlob, blobToFloat32, normalizeL2, cosine } from "./conversation-vec.js";

export class ConversationSummaryStore {
  constructor(private readonly db: DatabaseType) {}

  getSummary(threadId: string): { summary: string; coversUpTo: string; summaryTokens: number } | null {
    const row = this.db
      .prepare("SELECT summary, covers_up_to, summary_tokens FROM agent_thread_summary WHERE thread_id = ?")
      .get(threadId) as { summary: string; covers_up_to: string; summary_tokens: number } | undefined;
    if (!row) return null;
    return { summary: row.summary, coversUpTo: row.covers_up_to, summaryTokens: row.summary_tokens };
  }

  upsertSummary(args: { threadId: string; summary: string; coversUpTo: string; summaryTokens: number }): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO agent_thread_summary (thread_id, summary, covers_up_to, summary_tokens, updated_at)
         VALUES (?,?,?,?,?)
         ON CONFLICT(thread_id) DO UPDATE SET
           summary = excluded.summary,
           covers_up_to = excluded.covers_up_to,
           summary_tokens = excluded.summary_tokens,
           updated_at = excluded.updated_at`,
      )
      .run(args.threadId, args.summary, args.coversUpTo, args.summaryTokens, now);
  }

  appendMessageVectors(args: {
    threadId: string;
    items: ReadonlyArray<{ messageId: string; vector: number[] }>;
  }): void {
    if (args.items.length === 0) return;
    const now = new Date().toISOString();
    const stmt = this.db.prepare(
      `INSERT INTO agent_thread_message_vector (thread_id, message_id, embedding, dim, created_at)
       VALUES (?,?,?,?,?)
       ON CONFLICT(thread_id, message_id) DO NOTHING`,
    );
    const tx = this.db.transaction(() => {
      for (const it of args.items) {
        const normalized = normalizeL2(it.vector);
        stmt.run(args.threadId, it.messageId, float32ToBlob(normalized), normalized.length, now);
      }
    });
    tx();
  }

  hasVectors(threadId: string): boolean {
    const row = this.db
      .prepare("SELECT 1 FROM agent_thread_message_vector WHERE thread_id = ? LIMIT 1")
      .get(threadId);
    return row !== undefined;
  }

  searchVectors(args: {
    threadId: string;
    queryVector: number[];
    limit: number;
  }): Array<{ messageId: string; score: number }> {
    const rows = this.db
      .prepare("SELECT message_id, embedding FROM agent_thread_message_vector WHERE thread_id = ?")
      .all(args.threadId) as Array<{ message_id: string; embedding: Buffer }>;
    if (rows.length === 0) return [];
    const q = normalizeL2(args.queryVector);
    const scored = rows.map((r) => ({ messageId: r.message_id, score: cosine(q, blobToFloat32(r.embedding)) }));
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, args.limit);
  }
}
