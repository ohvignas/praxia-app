import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { AgentThreadStore } from "../../src/persistence/agent-thread-store.js";

function store() {
  const key = deriveKey("k", generateSalt());
  const db = openPraxiaDb({ path: join(mkdtempSync(join(tmpdir(), "praxia-agent-thread-")), "praxia.db"), key });
  return new AgentThreadStore(db);
}

describe("AgentThreadStore", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("creates a thread with the default title and reads it back scoped to its cabinet", () => {
    const s = store();
    const t = s.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null });
    expect(t?.title).toBe("Nouvelle conversation");
    expect(t?.case_id).toBeNull();
    expect(t?.pinned).toBe(false);
    expect(t?.status).toBe("regular");
    expect(s.getThread({ id: "t1", cabinet_id: "cab-1" })).toEqual(t);
  });

  it("createThread is idempotent : same cabinet + same id → returns the existing row, title preserved, single row", () => {
    const s = store();
    const first = s.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null, title: "Affaire X" });
    // Retry client (initialize() rejoué après timeout) : même id, sans titre → ne doit RIEN réinitialiser.
    const retry = s.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null });
    expect(retry).toEqual(first);
    expect(retry?.title).toBe("Affaire X");
    expect(s.listThreads({ cabinet_id: "cab-1", case_id: null })).toHaveLength(1);
  });

  it("createThread returns null when the id already belongs to another cabinet, and leaves the owner's row untouched", () => {
    const s = store();
    const owned = s.createThread({ id: "t1", cabinet_id: "cab-a", case_id: null, title: "Affaire A" });
    const stolen = s.createThread({ id: "t1", cabinet_id: "cab-b", case_id: null, title: "HACKED" });
    expect(stolen).toBeNull();
    expect(s.getThread({ id: "t1", cabinet_id: "cab-a" })).toEqual(owned);
    expect(s.listThreads({ cabinet_id: "cab-b", case_id: null })).toEqual([]);
  });

  it("scopes list by cabinet + case ; cabinet-wide (case_id null) is separate from a case scope", () => {
    const s = store();
    s.createThread({ id: "cab-wide", cabinet_id: "cab-1", case_id: null });
    s.createThread({ id: "case-a", cabinet_id: "cab-1", case_id: "case-a" });
    s.createThread({ id: "case-b", cabinet_id: "cab-1", case_id: "case-b" });

    expect(s.listThreads({ cabinet_id: "cab-1", case_id: null }).map((t) => t.id)).toEqual(["cab-wide"]);
    expect(s.listThreads({ cabinet_id: "cab-1", case_id: "case-a" }).map((t) => t.id)).toEqual(["case-a"]);
    expect(s.listThreads({ cabinet_id: "cab-1", case_id: "case-b" }).map((t) => t.id)).toEqual(["case-b"]);
  });

  it("pins a thread to the top of the list (pinned first)", () => {
    const s = store();
    s.createThread({ id: "old", cabinet_id: "cab-1", case_id: null });
    s.createThread({ id: "recent", cabinet_id: "cab-1", case_id: null });
    // Without pinning, the most recently touched is first.
    expect(s.listThreads({ cabinet_id: "cab-1", case_id: null }).map((t) => t.id)).toEqual(["recent", "old"]);
    // Pin the older one → it jumps to the top.
    s.updateThread({ id: "old", cabinet_id: "cab-1", pinned: true });
    expect(s.listThreads({ cabinet_id: "cab-1", case_id: null }).map((t) => t.id)).toEqual(["old", "recent"]);
  });

  it("renames a thread", () => {
    const s = store();
    s.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null });
    const updated = s.updateThread({ id: "t1", cabinet_id: "cab-1", title: "Affaire Dupont" });
    expect(updated?.title).toBe("Affaire Dupont");
    expect(s.getThread({ id: "t1", cabinet_id: "cab-1" })?.title).toBe("Affaire Dupont");
  });

  it("archives a thread (status)", () => {
    const s = store();
    s.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null });
    const updated = s.updateThread({ id: "t1", cabinet_id: "cab-1", status: "archived" });
    expect(updated?.status).toBe("archived");
    expect(s.getThread({ id: "t1", cabinet_id: "cab-1" })?.status).toBe("archived");
  });

  it("lists messages in insertion order even when created_at collides and ids would invert it", () => {
    // Reproduit le reload tronqué : user + assistant insérés dans la même milliseconde,
    // avec des ids aléatoires tels que l'enfant ("aaa…") trierait AVANT son parent ("zzz…").
    vi.useFakeTimers({ now: new Date("2026-06-09T10:00:00.000Z") });
    const s = store();
    s.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null });
    s.appendMessage({ thread_id: "t1", cabinet_id: "cab-1", id: "zzz-user", parent_id: null, format: "ai-sdk", content: '{"role":"user"}' });
    s.appendMessage({ thread_id: "t1", cabinet_id: "cab-1", id: "aaa-assistant", parent_id: "zzz-user", format: "ai-sdk", content: '{"role":"assistant"}' });
    const rows = s.listMessages({ thread_id: "t1", cabinet_id: "cab-1" });
    // Le parent doit sortir AVANT l'enfant, sinon le loader assistant-ui jette l'enfant (parent inconnu).
    expect(rows.map((r) => r.id)).toEqual(["zzz-user", "aaa-assistant"]);
    expect(rows[0]?.created_at).toBe(rows[1]?.created_at);
  });

  it("appends messages and lists them in created_at ASC order", () => {
    const s = store();
    s.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null });
    s.appendMessage({ thread_id: "t1", cabinet_id: "cab-1", id: "m1", parent_id: null, format: "ai-sdk", content: '{"role":"user"}' });
    s.appendMessage({ thread_id: "t1", cabinet_id: "cab-1", id: "m2", parent_id: "m1", format: "ai-sdk", content: '{"role":"assistant"}' });
    const rows = s.listMessages({ thread_id: "t1", cabinet_id: "cab-1" });
    expect(rows.map((r) => r.id)).toEqual(["m1", "m2"]);
    expect(rows[0]?.parent_id).toBeNull();
    expect(rows[1]?.parent_id).toBe("m1");
    expect(rows[1]?.content).toBe('{"role":"assistant"}');
  });

  it("appendMessage touches thread.updated_at (so it bubbles up in the list)", () => {
    const s = store();
    const created = s.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null });
    s.appendMessage({ thread_id: "t1", cabinet_id: "cab-1", id: "m1", parent_id: null, format: "ai-sdk", content: "{}" });
    const after = s.getThread({ id: "t1", cabinet_id: "cab-1" });
    expect(after?.updated_at).not.toBe("");
    expect(after && created && after.updated_at >= created.updated_at).toBe(true);
  });

  it("deleteThread cascades its messages", () => {
    const s = store();
    s.createThread({ id: "t1", cabinet_id: "cab-1", case_id: null });
    s.appendMessage({ thread_id: "t1", cabinet_id: "cab-1", id: "m1", parent_id: null, format: "ai-sdk", content: "{}" });
    s.deleteThread({ id: "t1", cabinet_id: "cab-1" });
    expect(s.getThread({ id: "t1", cabinet_id: "cab-1" })).toBeNull();
    // Messages gone too — listMessages returns empty even with a thread of the same id later.
    expect(s.listMessages({ thread_id: "t1", cabinet_id: "cab-1" })).toEqual([]);
  });

  it("setMessageFeedback persiste positive/negative/null, scopé cabinet", () => {
    const s = store();
    s.createThread({ id: "t1", cabinet_id: "cab1", case_id: null });
    s.appendMessage({ thread_id: "t1", cabinet_id: "cab1", id: "m1", parent_id: null, format: "ai-sdk", content: "{}" });
    expect(s.setMessageFeedback({ thread_id: "t1", cabinet_id: "cab1", message_id: "m1", feedback: "positive" })).toBe(true);
    expect(s.listMessages({ thread_id: "t1", cabinet_id: "cab1" })[0]?.feedback).toBe("positive");
    expect(s.setMessageFeedback({ thread_id: "t1", cabinet_id: "cab1", message_id: "m1", feedback: null })).toBe(true);
    expect(s.listMessages({ thread_id: "t1", cabinet_id: "cab1" })[0]?.feedback).toBeNull();
    // cross-cabinet → false, rien modifié
    expect(s.setMessageFeedback({ thread_id: "t1", cabinet_id: "cab2", message_id: "m1", feedback: "negative" })).toBe(false);
    expect(s.listMessages({ thread_id: "t1", cabinet_id: "cab1" })[0]?.feedback).toBeNull();
    // message inconnu dans un fil possédé → false
    expect(s.setMessageFeedback({ thread_id: "t1", cabinet_id: "cab1", message_id: "ghost", feedback: "negative" })).toBe(false);
  });

  it("appendMessage est idempotent sur l'id (pas de doublon serveur+client)", () => {
    const s = store();
    s.createThread({ id: "t1", cabinet_id: "cab1", case_id: null });
    const msg = { thread_id: "t1", cabinet_id: "cab1", id: "m1", parent_id: null, format: "ai-sdk", content: "{}" };
    s.appendMessage(msg);
    s.appendMessage(msg); // second append of the SAME id (server then client)
    const rows = s.listMessages({ thread_id: "t1", cabinet_id: "cab1" });
    expect(rows.filter((r) => r.id === "m1")).toHaveLength(1);
  });

  describe("cabinet isolation", () => {
    it("cabinet B cannot list, get, update, delete, or append to cabinet A's thread", () => {
      const s = store();
      s.createThread({ id: "ta", cabinet_id: "cab-a", case_id: null });
      s.appendMessage({ thread_id: "ta", cabinet_id: "cab-a", id: "m1", parent_id: null, format: "ai-sdk", content: "{}" });

      // list: cabinet B sees nothing of cabinet A.
      expect(s.listThreads({ cabinet_id: "cab-b", case_id: null })).toEqual([]);
      // get: invisible to cabinet B.
      expect(s.getThread({ id: "ta", cabinet_id: "cab-b" })).toBeNull();
      // update: no-op for cabinet B; cabinet A's title is untouched.
      expect(s.updateThread({ id: "ta", cabinet_id: "cab-b", title: "HACKED" })).toBeNull();
      expect(s.getThread({ id: "ta", cabinet_id: "cab-a" })?.title).toBe("Nouvelle conversation");
      // listMessages: cabinet B sees no messages of cabinet A's thread.
      expect(s.listMessages({ thread_id: "ta", cabinet_id: "cab-b" })).toEqual([]);
      // appendMessage: cabinet B cannot write into cabinet A's thread.
      s.appendMessage({ thread_id: "ta", cabinet_id: "cab-b", id: "m2", parent_id: null, format: "ai-sdk", content: "{}" });
      expect(s.listMessages({ thread_id: "ta", cabinet_id: "cab-a" }).map((m) => m.id)).toEqual(["m1"]);
      // delete: cabinet B cannot delete cabinet A's thread.
      s.deleteThread({ id: "ta", cabinet_id: "cab-b" });
      expect(s.getThread({ id: "ta", cabinet_id: "cab-a" })).not.toBeNull();
    });
  });
});
