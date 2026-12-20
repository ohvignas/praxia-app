import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { AgentThreadStore } from "../../src/persistence/agent-thread-store.js";
import { ConversationSummaryStore } from "../../src/api/v1/praxia/agent/compaction/conversation-summary-store.js";

function stores() {
  const key = deriveKey("k", generateSalt());
  const db = openPraxiaDb({
    path: join(mkdtempSync(join(tmpdir(), "praxia-thread-cleanup-")), "praxia.db"),
    key,
  });
  return { threads: new AgentThreadStore(db), summaries: new ConversationSummaryStore(db) };
}

describe("AgentThreadStore.deleteThread — cleanup compaction (résumé + vecteurs)", () => {
  it("supprime aussi le résumé et les vecteurs du thread", () => {
    const { threads, summaries } = stores();
    threads.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null });
    summaries.upsertSummary({ threadId: "t1", summary: "S1", coversUpTo: "m1", summaryTokens: 5 });
    summaries.appendMessageVectors({ threadId: "t1", items: [{ messageId: "m1", vector: [1, 0, 0] }] });
    // pré-condition : présents avant suppression
    expect(summaries.getSummary("t1")).not.toBeNull();
    expect(summaries.hasVectors("t1")).toBe(true);

    threads.deleteThread({ id: "t1", cabinet_id: "cab-1" });

    expect(threads.getThread({ id: "t1", cabinet_id: "cab-1" })).toBeNull();
    expect(summaries.getSummary("t1")).toBeNull();
    expect(summaries.hasVectors("t1")).toBe(false);
  });

  it("ne touche PAS le résumé/les vecteurs si l'appartenance au cabinet échoue", () => {
    const { threads, summaries } = stores();
    threads.createThread({ id: "t1", cabinet_id: "cab-a", case_id: null });
    summaries.upsertSummary({ threadId: "t1", summary: "S1", coversUpTo: "m1", summaryTokens: 5 });
    summaries.appendMessageVectors({ threadId: "t1", items: [{ messageId: "m1", vector: [1, 0, 0] }] });

    // mauvais cabinet -> no-op (guard d'isolation), rien n'est nettoyé
    threads.deleteThread({ id: "t1", cabinet_id: "cab-b" });

    expect(summaries.getSummary("t1")).not.toBeNull();
    expect(summaries.hasVectors("t1")).toBe(true);
  });
});
