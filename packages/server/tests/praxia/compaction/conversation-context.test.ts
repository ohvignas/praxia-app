import { describe, it, expect, beforeEach, vi } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../../src/persistence/schema.js";
import { ConversationSummaryStore } from "../../../src/api/v1/praxia/agent/compaction/conversation-summary-store.js";
import { buildCompactedMessages, scheduleCompaction } from "../../../src/api/v1/praxia/agent/compaction/conversation-context.js";

function freshStore(): ConversationSummaryStore {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id,name,is_seed,created_at) VALUES ('c','T',0,'2026-01-01T00:00:00.000Z')").run();
  db.prepare("INSERT INTO agent_thread (id,cabinet_id,case_id,title,status,pinned,created_at,updated_at) VALUES ('t1','c',NULL,'T','regular',0,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')").run();
  return new ConversationSummaryStore(db);
}
const embed = (): Promise<number[]> => Promise.resolve([0.1, 0.2, 0.3]);
const longMsg = (role: string, n: number, id: string) => ({ id, role, content: "mot ".repeat(n) });

describe("buildCompactedMessages", () => {
  let store: ConversationSummaryStore;
  beforeEach(() => { store = freshStore(); });

  it("petit historique -> renvoie tel quel, sans résumé", async () => {
    const r = await buildCompactedMessages({
      store, embed, threadId: "t1",
      messages: [{ role: "user", content: "salut" }],
      numCtx: 8192, systemTokens: 1000, sourcesTokens: 0,
    });
    expect(r.messages).toEqual([{ role: "user", content: "salut" }]);
    expect(r.usedSummary).toBe(false);
  });

  it("injecte le résumé existant comme message système en tête", async () => {
    store.upsertSummary({ threadId: "t1", summary: "## Faits clés\nDossier Dupont", coversUpTo: "m1", summaryTokens: 10 });
    const r = await buildCompactedMessages({
      store, embed, threadId: "t1",
      messages: [longMsg("user", 3000, "m2"), { role: "user", content: "et ensuite ?" }],
      numCtx: 8192, systemTokens: 1000, sourcesTokens: 0,
    });
    expect(r.usedSummary).toBe(true);
    expect(r.messages[0]!.role).toBe("system");
    expect(r.messages[0]!.content).toContain("Dupont");
    // le dernier message vive est conservé
    expect(r.messages[r.messages.length - 1]).toEqual({ role: "user", content: "et ensuite ?" });
  });

  it("threadId null -> compaction en mémoire sans persistance (jamais d'erreur)", async () => {
    const r = await buildCompactedMessages({
      store, embed, threadId: null,
      messages: [{ role: "user", content: "x" }],
      numCtx: 8192, systemTokens: 1000, sourcesTokens: 0,
    });
    expect(r.messages.length).toBeGreaterThanOrEqual(1);
  });

  it("liveCount = nombre de messages gardés ; systemBlocks contient le résumé", async () => {
    store.upsertSummary({ threadId: "t1", summary: "## Faits clés\nDossier Dupont", coversUpTo: "m1", summaryTokens: 10 });
    const r = await buildCompactedMessages({
      store, embed, threadId: "t1",
      messages: [longMsg("user", 3000, "m2"), { role: "user", content: "et ensuite ?" }],
      numCtx: 8192, systemTokens: 1000, sourcesTokens: 0,
    });
    expect(r.liveCount).toBe(1);
    expect(r.systemBlocks).toHaveLength(1);
    expect(r.systemBlocks[0]!.role).toBe("system");
    expect(r.systemBlocks[0]!.content).toContain("<resume_conversation>");
  });
});

describe("scheduleCompaction", () => {
  it("respecte le verrou in-flight (un seul job par thread)", async () => {
    const store = freshStore();
    const inFlight = new Set<string>();
    const failures = new Set<string>();
    const llm = { chat: vi.fn(() => Promise.resolve({ message: { content: "RESUME" } })) };
    const common = { inFlight, failures, masking: null, store, llm, embed, model: "m", threadId: "t1",
      messages: [longMsg("user", 4000, "m1"), longMsg("assistant", 4000, "m2")],
      numCtx: 8192, systemTokens: 500, sourcesTokens: 0 };
    scheduleCompaction(common);
    scheduleCompaction(common); // 2e appel ignoré tant que le 1er tourne
    expect(inFlight.has("t1")).toBe(true);
    // laisse le microtask se terminer
    await new Promise((r) => setTimeout(r, 20));
    expect(llm.chat).toHaveBeenCalledTimes(1);
    expect(inFlight.has("t1")).toBe(false);
    expect(store.getSummary("t1")?.summary).toBe("RESUME");
  });
});
