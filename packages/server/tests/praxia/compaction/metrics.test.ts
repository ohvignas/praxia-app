import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../../src/persistence/schema.js";
import { ConversationSummaryStore } from "../../../src/api/v1/praxia/agent/compaction/conversation-summary-store.js";
import { indexMessages, recallRelevant } from "../../../src/api/v1/praxia/agent/compaction/conversation-memory-index.js";
import { compactionMetrics, resetCompactionMetrics } from "../../../src/api/v1/praxia/agent/compaction/metrics.js";

function freshStore(): ConversationSummaryStore {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id,name,is_seed,created_at) VALUES ('c','T',0,'2026-01-01T00:00:00.000Z')").run();
  db.prepare("INSERT INTO agent_thread (id,cabinet_id,case_id,title,status,pinned,created_at,updated_at) VALUES ('t1','c',NULL,'T','regular',0,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();
  return new ConversationSummaryStore(db);
}

// embed fonctionnel minimal
const okEmbed = (_text: string): Promise<number[]> => Promise.resolve([0.1, 0.2, 0.3]);
// embed qui echoue
const failEmbed = (): Promise<number[]> => Promise.reject(new Error("bge-m3 absent"));

describe("compactionMetrics", () => {
  let store: ConversationSummaryStore;

  beforeEach(() => {
    store = freshStore();
    resetCompactionMetrics();
  });

  it("indexFailures incremente quand embed echoue", async () => {
    expect(compactionMetrics.indexFailures).toBe(0);
    await indexMessages({
      embed: failEmbed,
      store,
      threadId: "t1",
      messages: [{ id: "m1", role: "user", content: "test" }],
    });
    expect(compactionMetrics.indexFailures).toBe(1);
    expect(compactionMetrics.indexed).toBe(0);
  });

  it("indexed incremente du nombre de messages indexes avec succes", async () => {
    expect(compactionMetrics.indexed).toBe(0);
    await indexMessages({
      embed: okEmbed,
      store,
      threadId: "t1",
      messages: [
        { id: "m1", role: "user", content: "montant 4 500 EUR" },
        { id: "m2", role: "assistant", content: "bien note" },
      ],
    });
    expect(compactionMetrics.indexed).toBe(2);
    expect(compactionMetrics.indexFailures).toBe(0);
  });

  it("recallFailures incremente quand embed echoue au recall", async () => {
    // d'abord indexer pour que hasVectors() renvoie true
    await indexMessages({
      embed: okEmbed,
      store,
      threadId: "t1",
      messages: [{ id: "m1", role: "user", content: "montant 4 500 EUR" }],
    });
    resetCompactionMetrics();

    expect(compactionMetrics.recallFailures).toBe(0);
    await recallRelevant({ embed: failEmbed, store, threadId: "t1", query: "montant", limit: 1 });
    expect(compactionMetrics.recallFailures).toBe(1);
  });

  it("resetCompactionMetrics remet tous les compteurs a zero", async () => {
    await indexMessages({ embed: failEmbed, store, threadId: "t1", messages: [{ id: "m1", role: "user", content: "x" }] });
    expect(compactionMetrics.indexFailures).toBe(1);
    resetCompactionMetrics();
    expect(compactionMetrics.indexFailures).toBe(0);
    expect(compactionMetrics.indexed).toBe(0);
    expect(compactionMetrics.summaries).toBe(0);
    expect(compactionMetrics.summaryFailures).toBe(0);
    expect(compactionMetrics.recalls).toBe(0);
    expect(compactionMetrics.recallFailures).toBe(0);
  });
});
