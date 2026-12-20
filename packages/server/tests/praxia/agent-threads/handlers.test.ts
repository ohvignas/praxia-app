import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";

import {
  handleAppendAgentThreadMessage,
  handleCreateAgentThread,
  handleDeleteAgentThread,
  handleGetAgentThread,
  handleListAgentThreadMessages,
  handleListAgentThreads,
  handlePatchAgentThread,
  handleSetAgentMessageFeedback,
} from "../../../src/api/v1/praxia/index.js";
import type { AgentThreadStoreApi } from "../../../src/persistence/agent-thread-store.js";
import { AgentThreadStore } from "../../../src/persistence/agent-thread-store.js";
import { openPraxiaDb } from "../../../src/persistence/db.js";
import { makePraxiaCtx } from "../_fixtures.js";

/** ctx (cabinet cab-1 via valid-token) + vrai AgentThreadStore sur DB chiffrée de test. */
function withThreadStore() {
  const ctx = makePraxiaCtx();
  const key = deriveKey("k", generateSalt());
  const db = openPraxiaDb({ path: join(mkdtempSync(join(tmpdir(), "praxia-threads-h-")), "praxia.db"), key });
  const store = new AgentThreadStore(db);
  (ctx as { agentThreads?: AgentThreadStoreApi | null }).agentThreads = store;
  return { ctx, store };
}

describe("handleListThreads / handleCreateThread", () => {
  it("creates a thread and lists it in the cabinet-wide scope (no caseId)", async () => {
    const { ctx } = withThreadStore();
    const created = await handleCreateAgentThread({ id: "t1" }, "valid-token", ctx);
    expect(created.ok).toBe(true);
    if (created.ok) expect(created.body).toMatchObject({ id: "t1", title: "Nouvelle conversation", pinned: false });

    const list = await handleListAgentThreads(undefined, "valid-token", ctx);
    expect(list.ok).toBe(true);
    if (list.ok) expect(list.body.data.map((t) => t.id)).toEqual(["t1"]);
  });

  it("scopes by caseId : a case thread is not listed in the cabinet-wide scope", async () => {
    const { ctx } = withThreadStore();
    await handleCreateAgentThread({ id: "wide" }, "valid-token", ctx);
    await handleCreateAgentThread({ id: "case-1", caseId: "case-1" }, "valid-token", ctx);

    const wide = await handleListAgentThreads(undefined, "valid-token", ctx);
    const scoped = await handleListAgentThreads("case-1", "valid-token", ctx);
    if (wide.ok) expect(wide.body.data.map((t) => t.id)).toEqual(["wide"]);
    if (scoped.ok) expect(scoped.body.data.map((t) => t.id)).toEqual(["case-1"]);
  });

  it("is idempotent on client retry : POST twice with the same id → 200 twice, same ThreadView, title preserved", async () => {
    const { ctx } = withThreadStore();
    const first = await handleCreateAgentThread({ id: "t1" }, "valid-token", ctx);
    expect(first.ok).toBe(true);
    // Le client renomme puis rejoue le POST (timeout → retry) : le titre ne doit PAS être réinitialisé.
    await handlePatchAgentThread("t1", { title: "Affaire X" }, "valid-token", ctx);
    const retry = await handleCreateAgentThread({ id: "t1" }, "valid-token", ctx);
    expect(retry.ok).toBe(true);
    if (first.ok && retry.ok) {
      expect(first.status).toBe(200);
      expect(retry.status).toBe(200);
      expect(retry.body.id).toBe("t1");
      expect(retry.body.title).toBe("Affaire X");
    }
    const list = await handleListAgentThreads(undefined, "valid-token", ctx);
    if (list.ok) expect(list.body.data.map((t) => t.id)).toEqual(["t1"]);
  });

  it("401 without a valid token", async () => {
    const { ctx } = withThreadStore();
    const r = await handleListAgentThreads(undefined, null, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("500 when the store is unavailable", async () => {
    const ctx = makePraxiaCtx();
    (ctx as { agentThreads?: AgentThreadStoreApi | null }).agentThreads = null;
    const r = await handleListAgentThreads(undefined, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

describe("handlePatchThread (rename / archive / pin)", () => {
  it("renames a thread", async () => {
    const { ctx } = withThreadStore();
    await handleCreateAgentThread({ id: "t1" }, "valid-token", ctx);
    const r = await handlePatchAgentThread("t1", { title: "Affaire X" }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.title).toBe("Affaire X");
  });

  it("archives a thread", async () => {
    const { ctx } = withThreadStore();
    await handleCreateAgentThread({ id: "t1" }, "valid-token", ctx);
    const r = await handlePatchAgentThread("t1", { status: "archived" }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body.status).toBe("archived");
  });

  it("pins a thread to the top of the list", async () => {
    const { ctx } = withThreadStore();
    await handleCreateAgentThread({ id: "old" }, "valid-token", ctx);
    await handleCreateAgentThread({ id: "recent" }, "valid-token", ctx);
    await handlePatchAgentThread("old", { pinned: true }, "valid-token", ctx);
    const list = await handleListAgentThreads(undefined, "valid-token", ctx);
    if (list.ok) expect(list.body.data.map((t) => t.id)).toEqual(["old", "recent"]);
  });

  it("404 patching a thread of another cabinet", async () => {
    const { ctx } = withThreadStore();
    const r = await handlePatchAgentThread("ghost", { title: "x" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
  });
});

describe("handleDeleteThread", () => {
  it("deletes a thread and returns removed:true", async () => {
    const { ctx } = withThreadStore();
    await handleCreateAgentThread({ id: "t1" }, "valid-token", ctx);
    const r = await handleDeleteAgentThread("t1", "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body).toEqual({ removed: true });
    const after = await handleGetAgentThread("t1", "valid-token", ctx);
    expect(after.ok).toBe(false);
    if (!after.ok) expect(after.status).toBe(404);
  });

  it("404 deleting an unknown thread", async () => {
    const { ctx } = withThreadStore();
    const r = await handleDeleteAgentThread("nope", "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);
  });
});

describe("messages — append + list", () => {
  it("appends two messages and lists them in order", async () => {
    const { ctx } = withThreadStore();
    await handleCreateAgentThread({ id: "t1" }, "valid-token", ctx);
    await handleAppendAgentThreadMessage(
      "t1",
      { id: "m1", parent_id: null, format: "ai-sdk", content: '{"role":"user"}' },
      "valid-token",
      ctx,
    );
    const second = await handleAppendAgentThreadMessage(
      "t1",
      { id: "m2", parent_id: "m1", format: "ai-sdk", content: '{"role":"assistant"}' },
      "valid-token",
      ctx,
    );
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.body).toEqual({ ok: true });

    const list = await handleListAgentThreadMessages("t1", "valid-token", ctx);
    expect(list.ok).toBe(true);
    if (list.ok) {
      expect(list.body.data.map((m) => m.id)).toEqual(["m1", "m2"]);
      expect(list.body.data[1]).toEqual({
        id: "m2",
        parent_id: "m1",
        format: "ai-sdk",
        content: '{"role":"assistant"}',
        feedback: null,
      });
    }
  });

  it("404 appending to / listing a thread of another cabinet", async () => {
    const { ctx } = withThreadStore();
    const append = await handleAppendAgentThreadMessage(
      "ghost",
      { id: "m1", parent_id: null, format: "ai-sdk", content: "{}" },
      "valid-token",
      ctx,
    );
    expect(append.ok).toBe(false);
    if (!append.ok) expect(append.status).toBe(404);

    const list = await handleListAgentThreadMessages("ghost", "valid-token", ctx);
    expect(list.ok).toBe(false);
    if (!list.ok) expect(list.status).toBe(404);
  });
});

describe("messages — feedback 👍👎", () => {
  async function withMessage() {
    const { ctx, store } = withThreadStore();
    await handleCreateAgentThread({ id: "t1" }, "valid-token", ctx);
    await handleAppendAgentThreadMessage(
      "t1",
      { id: "m1", parent_id: null, format: "ai-sdk", content: "{}" },
      "valid-token",
      ctx,
    );
    return { ctx, store };
  }

  it("sets, switches, and clears feedback on a message (persisted in the store)", async () => {
    const { ctx, store } = await withMessage();
    const pos = await handleSetAgentMessageFeedback("t1", "m1", { feedback: "positive" }, "valid-token", ctx);
    expect(pos.ok).toBe(true);
    if (pos.ok) {
      expect(pos.status).toBe(200);
      expect(pos.body).toEqual({ id: "m1", feedback: "positive" });
    }
    expect(store.listMessages({ thread_id: "t1", cabinet_id: "cab-1" })[0]?.feedback).toBe("positive");

    const neg = await handleSetAgentMessageFeedback("t1", "m1", { feedback: "negative" }, "valid-token", ctx);
    if (neg.ok) expect(neg.body).toEqual({ id: "m1", feedback: "negative" });

    const cleared = await handleSetAgentMessageFeedback("t1", "m1", { feedback: null }, "valid-token", ctx);
    expect(cleared.ok).toBe(true);
    if (cleared.ok) expect(cleared.body).toEqual({ id: "m1", feedback: null });
    expect(store.listMessages({ thread_id: "t1", cabinet_id: "cab-1" })[0]?.feedback).toBeNull();
  });

  it("400 on a garbage body", async () => {
    const { ctx } = await withMessage();
    const r = await handleSetAgentMessageFeedback("t1", "m1", { feedback: "meh" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("404 on a thread of another cabinet and on an unknown message", async () => {
    const { ctx } = await withMessage();
    const ghostThread = await handleSetAgentMessageFeedback("ghost", "m1", { feedback: "positive" }, "valid-token", ctx);
    expect(ghostThread.ok).toBe(false);
    if (!ghostThread.ok) expect(ghostThread.status).toBe(404);

    const ghostMessage = await handleSetAgentMessageFeedback("t1", "ghost", { feedback: "positive" }, "valid-token", ctx);
    expect(ghostMessage.ok).toBe(false);
    if (!ghostMessage.ok) expect(ghostMessage.status).toBe(404);
  });

  it("401 without a valid token", async () => {
    const { ctx } = await withMessage();
    const r = await handleSetAgentMessageFeedback("t1", "m1", { feedback: "positive" }, null, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("500 when the store is unavailable", async () => {
    const ctx = makePraxiaCtx();
    (ctx as { agentThreads?: AgentThreadStoreApi | null }).agentThreads = null;
    const r = await handleSetAgentMessageFeedback("t1", "m1", { feedback: "positive" }, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
  });
});

describe("cabinet isolation", () => {
  // Cabinet A owns the thread (cab-1 / valid-token) ; cabinet B (cab-2 / token-b) must never reach it.
  function withTwoCabinets() {
    const key = deriveKey("k", generateSalt());
    const db = openPraxiaDb({ path: join(mkdtempSync(join(tmpdir(), "praxia-threads-iso-")), "praxia.db"), key });
    const store = new AgentThreadStore(db);

    const ctxA = makePraxiaCtx({ userId: 1, cabinetId: "cab-1", isAdmin: false });
    (ctxA as { agentThreads?: AgentThreadStoreApi | null }).agentThreads = store;
    const ctxB = makePraxiaCtx({ userId: 2, cabinetId: "cab-2", isAdmin: false });
    (ctxB as { agentThreads?: AgentThreadStoreApi | null }).agentThreads = store;
    return { ctxA, ctxB };
  }

  it("cabinet B gets 404 on get/patch/delete/listMessages/append and never sees A's thread", async () => {
    const { ctxA, ctxB } = withTwoCabinets();
    await handleCreateAgentThread({ id: "ta" }, "valid-token", ctxA);
    await handleAppendAgentThreadMessage(
      "ta",
      { id: "m1", parent_id: null, format: "ai-sdk", content: "{}" },
      "valid-token",
      ctxA,
    );

    // B's list is empty.
    const bList = await handleListAgentThreads(undefined, "valid-token", ctxB);
    if (bList.ok) expect(bList.body.data).toEqual([]);

    // get/patch/delete/listMessages/append all 404 for B.
    for (const r of [
      await handleGetAgentThread("ta", "valid-token", ctxB),
      await handlePatchAgentThread("ta", { title: "HACKED" }, "valid-token", ctxB),
      await handleDeleteAgentThread("ta", "valid-token", ctxB),
      await handleListAgentThreadMessages("ta", "valid-token", ctxB),
      await handleAppendAgentThreadMessage("ta", { id: "x", parent_id: null, format: "ai-sdk", content: "{}" }, "valid-token", ctxB),
    ]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.status).toBe(404);
    }

    // A's thread is untouched : title intact, only its own message present.
    const aThread = await handleGetAgentThread("ta", "valid-token", ctxA);
    if (aThread.ok) expect(aThread.body.title).toBe("Nouvelle conversation");
    const aMsgs = await handleListAgentThreadMessages("ta", "valid-token", ctxA);
    if (aMsgs.ok) expect(aMsgs.body.data.map((m) => m.id)).toEqual(["m1"]);
  });

  it("cabinet B creating a thread with an id already owned by A gets 404 and A's row is untouched", async () => {
    const { ctxA, ctxB } = withTwoCabinets();
    await handleCreateAgentThread({ id: "ta" }, "valid-token", ctxA);
    await handlePatchAgentThread("ta", { title: "Affaire A" }, "valid-token", ctxA);

    const r = await handleCreateAgentThread({ id: "ta" }, "valid-token", ctxB);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(404);

    // A keeps its thread intact, B still sees nothing.
    const aThread = await handleGetAgentThread("ta", "valid-token", ctxA);
    if (aThread.ok) expect(aThread.body.title).toBe("Affaire A");
    const bList = await handleListAgentThreads(undefined, "valid-token", ctxB);
    if (bList.ok) expect(bList.body.data).toEqual([]);
  });
});
