import { describe, it, expect } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../../src/persistence/schema.js";
import { ConversationSummaryStore } from "../../../src/api/v1/praxia/agent/compaction/conversation-summary-store.js";
import { AgentThreadStore } from "../../../src/persistence/agent-thread-store.js";
import { handleGetAgentThreadSummary } from "../../../src/api/v1/praxia/agent-threads/handlers.js";
import { makePraxiaCtx } from "../_fixtures.js";

// Construit un contexte minimal avec un store de compaction et un store de threads.
// On réutilise makePraxiaCtx (requireAuth absent -> verifyBearer "valid-token") et on
// y injecte agentThreads + conversationCompaction sur la même DB en mémoire.
function makeCtx() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  // Cabinet requis par la FK de agent_thread
  db.prepare("INSERT INTO cabinet (id,name,is_seed,created_at) VALUES ('cab-1','T',0,'2026-01-01T00:00:00.000Z')").run();
  db.prepare(
    "INSERT INTO agent_thread (id,cabinet_id,case_id,title,status,pinned,created_at,updated_at) VALUES ('t1','cab-1',NULL,'T','regular',0,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')",
  ).run();

  const conversationCompaction = new ConversationSummaryStore(db);
  conversationCompaction.upsertSummary({ threadId: "t1", summary: "## Faits clés\nOK", coversUpTo: "m1", summaryTokens: 5 });

  const agentThreads = new AgentThreadStore(db);

  // makePraxiaCtx retourne un ctx avec auth qui accepte "valid-token" -> identity { userId: 42, cabinetId: "cab-1" }
  const ctx = makePraxiaCtx();
  (ctx as unknown as { agentThreads: unknown }).agentThreads = agentThreads;
  (ctx as unknown as { conversationCompaction: unknown }).conversationCompaction = conversationCompaction;
  return ctx;
}

describe("handleGetAgentThreadSummary", () => {
  it("renvoie le résumé du thread", async () => {
    const ctx = makeCtx();
    const out = await handleGetAgentThreadSummary("t1", "valid-token", ctx);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.body.summary).toContain("Faits clés");
  });

  it("renvoie summary null si aucun résumé (thread inconnu)", async () => {
    const ctx = makeCtx();
    const out = await handleGetAgentThreadSummary("inconnu", "valid-token", ctx);
    // Le thread n'existe pas -> 404
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.status).toBe(404);
  });

  it("renvoie summary null si le thread existe mais n'a pas de résumé", async () => {
    const db = new Database(":memory:");
    db.exec(SCHEMA_SQL);
    db.prepare("INSERT INTO cabinet (id,name,is_seed,created_at) VALUES ('cab-1','T',0,'2026-01-01T00:00:00.000Z')").run();
    db.prepare(
      "INSERT INTO agent_thread (id,cabinet_id,case_id,title,status,pinned,created_at,updated_at) VALUES ('t2','cab-1',NULL,'T','regular',0,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')",
    ).run();
    const ctx = makePraxiaCtx();
    (ctx as unknown as { agentThreads: unknown }).agentThreads = new AgentThreadStore(db);
    (ctx as unknown as { conversationCompaction: unknown }).conversationCompaction = new ConversationSummaryStore(db);
    const out = await handleGetAgentThreadSummary("t2", "valid-token", ctx);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.body.summary).toBeNull();
  });

  it("401 sans token valide", async () => {
    const ctx = makeCtx();
    const out = await handleGetAgentThreadSummary("t1", null, ctx);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.status).toBe(401);
  });
});
