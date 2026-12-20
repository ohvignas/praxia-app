import { describe, it, expect } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../../src/persistence/schema.js";
import { ConversationSummaryStore } from "../../../src/api/v1/praxia/agent/compaction/conversation-summary-store.js";
import { buildCompactedMessages } from "../../../src/api/v1/praxia/agent/compaction/conversation-context.js";
import { effectiveNumCtx } from "../../../src/api/v1/praxia/agent/compaction/conversation-budget.js";

function freshStore(): ConversationSummaryStore {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id,name,is_seed,created_at) VALUES ('c','T',0,'2026-01-01T00:00:00.000Z')").run();
  db.prepare("INSERT INTO agent_thread (id,cabinet_id,case_id,title,status,pinned,created_at,updated_at) VALUES ('t1','c',NULL,'T','regular',0,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();
  return new ConversationSummaryStore(db);
}

describe("intégration compaction (assembleur)", () => {
  it("sur 100 tours, le prompt assemblé reste sous le hardCap num_ctx", async () => {
    const store = freshStore();
    store.upsertSummary({ threadId: "t1", summary: "## Faits clés\nDossier Z, montant 9000 EUR", coversUpTo: "m1", summaryTokens: 20 });
    const messages = Array.from({ length: 200 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 === 0 ? "user" : "assistant",
      content: "Lorem ipsum dolor sit amet ".repeat(40),
    }));
    const numCtx = effectiveNumCtx();
    const r = await buildCompactedMessages({
      store, embed: () => Promise.resolve([0.1, 0.2, 0.3]), threadId: "t1",
      messages, numCtx, systemTokens: 1200, sourcesTokens: 2000,
    });
    const total = r.messages.reduce((acc, m) => acc + Math.ceil(m.content.length / 4) + 4, 0);
    expect(total).toBeLessThan(numCtx - 1500);
    expect(r.usedSummary).toBe(true);
  });
});
