import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../../src/persistence/schema.js";
import { ConversationSummaryStore } from "../../../src/api/v1/praxia/agent/compaction/conversation-summary-store.js";
import { indexMessages, recallRelevant } from "../../../src/api/v1/praxia/agent/compaction/conversation-memory-index.js";

function freshStore(): ConversationSummaryStore {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id,name,is_seed,created_at) VALUES ('c','T',0,'2026-01-01T00:00:00.000Z')").run();
  db.prepare("INSERT INTO agent_thread (id,cabinet_id,case_id,title,status,pinned,created_at,updated_at) VALUES ('t1','c',NULL,'T','regular',0,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();
  return new ConversationSummaryStore(db);
}

// embed déterministe : map un mot-clé à un axe.
const fakeEmbed = (text: string): Promise<number[]> => {
  const t = text.toLowerCase();
  return Promise.resolve([t.includes("montant") ? 1 : 0, t.includes("audience") ? 1 : 0, 0.01]);
};

describe("conversation-memory-index", () => {
  let store: ConversationSummaryStore;
  beforeEach(() => { store = freshStore(); });

  it("indexe puis rappelle le message le plus pertinent", async () => {
    const n = await indexMessages({
      embed: fakeEmbed,
      store,
      threadId: "t1",
      messages: [
        { id: "m1", role: "user", content: "le montant est 4500 EUR" },
        { id: "m2", role: "user", content: "audience le 12 mars" },
      ],
    });
    expect(n).toBe(2);
    const hits = await recallRelevant({ embed: fakeEmbed, store, threadId: "t1", query: "quel montant déjà ?", limit: 1 });
    expect(hits).toEqual(["m1"]);
  });

  it("dégrade en douceur si embed échoue (index)", async () => {
    const boom = (): Promise<number[]> => Promise.reject(new Error("bge-m3 absent"));
    const n = await indexMessages({ embed: boom, store, threadId: "t1", messages: [{ id: "m1", role: "user", content: "x" }] });
    expect(n).toBe(0);
    expect(store.hasVectors("t1")).toBe(false);
  });

  it("dégrade en douceur si embed échoue (recall -> [])", async () => {
    const boom = (): Promise<number[]> => Promise.reject(new Error("bge-m3 absent"));
    const hits = await recallRelevant({ embed: boom, store, threadId: "t1", query: "x", limit: 3 });
    expect(hits).toEqual([]);
  });
});
