import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../../src/persistence/schema.js";
import { ConversationSummaryStore } from "../../../src/api/v1/praxia/agent/compaction/conversation-summary-store.js";

function fresh(): ConversationSummaryStore {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare(
    "INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab1','Test',0,'2026-01-01T00:00:00.000Z')",
  ).run();
  db.prepare(
    "INSERT INTO agent_thread (id, cabinet_id, case_id, title, status, pinned, created_at, updated_at) VALUES ('t1','cab1',NULL,'T','regular',0,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')",
  ).run();
  return new ConversationSummaryStore(db);
}

describe("ConversationSummaryStore", () => {
  let store: ConversationSummaryStore;
  beforeEach(() => { store = fresh(); });

  it("retourne null quand aucun résumé", () => {
    expect(store.getSummary("t1")).toBeNull();
  });

  it("upsert puis lit un résumé (remplace au second upsert)", () => {
    store.upsertSummary({ threadId: "t1", summary: "S1", coversUpTo: "m5", summaryTokens: 12 });
    expect(store.getSummary("t1")).toEqual({ summary: "S1", coversUpTo: "m5", summaryTokens: 12 });
    store.upsertSummary({ threadId: "t1", summary: "S2", coversUpTo: "m9", summaryTokens: 20 });
    expect(store.getSummary("t1")).toEqual({ summary: "S2", coversUpTo: "m9", summaryTokens: 20 });
  });

  it("indexe des vecteurs et retrouve le plus proche par cosinus", () => {
    store.appendMessageVectors({
      threadId: "t1",
      items: [
        { messageId: "mA", vector: [1, 0, 0] },
        { messageId: "mB", vector: [0, 1, 0] },
      ],
    });
    expect(store.hasVectors("t1")).toBe(true);
    const hits = store.searchVectors({ threadId: "t1", queryVector: [0.9, 0.1, 0], limit: 1 });
    expect(hits).toHaveLength(1);
    expect(hits[0]!.messageId).toBe("mA");
  });

  it("isole les vecteurs par thread", () => {
    store.appendMessageVectors({ threadId: "t1", items: [{ messageId: "mA", vector: [1, 0, 0] }] });
    const hits = store.searchVectors({ threadId: "tX", queryVector: [1, 0, 0], limit: 3 });
    expect(hits).toEqual([]);
  });
});
