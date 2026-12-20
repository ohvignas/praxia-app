import { describe, expect, it, vi } from "vitest";

import { InMemoryOtsClient } from "../../src/timestamping/opentimestamps-client.js";
import { TimestampPublisher } from "../../src/timestamping/publisher.js";
import type {
  AuditAnchorClient,
  AuditChainHead,
  OtsProof,
  OtsStore,
} from "../../src/timestamping/types.js";

function makeStore() {
  const saved: OtsProof[] = [];
  const store: OtsStore = {
    save: vi.fn<(p: OtsProof) => Promise<string>>(async (p) => {
      saved.push(p);
      return Promise.resolve(`~/.praxia/timestamps/${p.hashHex.slice(0, 8)}.ots`);
    }),
    list: vi.fn<() => Promise<OtsProof[]>>(() => Promise.resolve(saved)),
  };
  return { store, saved };
}

function makeAudit(head: { headHash: string; entriesCount: number } | null): AuditChainHead {
  return { getChainHead: vi.fn<() => Promise<{ headHash: string; entriesCount: number } | null>>(() => Promise.resolve(head)) };
}

const HASH = "f".repeat(64);

describe("TimestampPublisher.tick", () => {
  it("retourne no_entries si la chaîne est vide", async () => {
    const audit = makeAudit(null);
    const publishAuditHash = vi.fn();
    const anchor: AuditAnchorClient = { publishAuditHash };
    const { store } = makeStore();
    const pub = new TimestampPublisher({
      client: new InMemoryOtsClient(),
      store,
      audit,
      anchor,
    });
    const r = await pub.tick();
    expect(r.status).toBe("no_entries");
    expect(publishAuditHash).not.toHaveBeenCalled();
  });

  it("submit + save + publish quand un head existe", async () => {
    const audit = makeAudit({ headHash: HASH, entriesCount: 42 });
    const anchor: AuditAnchorClient = {
      publishAuditHash: vi.fn(() => Promise.resolve({ ots_receipt_id: "rcpt-1" })),
    };
    const { store, saved } = makeStore();
    const pub = new TimestampPublisher({
      client: new InMemoryOtsClient(),
      store,
      audit,
      anchor,
    });
    const r = await pub.tick();
    expect(r.status).toBe("published");
    if (r.status === "published") {
      expect(r.headHash).toBe(HASH);
      expect(r.entriesCount).toBe(42);
      expect(r.receiptId).toBe("rcpt-1");
    }
    expect(saved).toHaveLength(1);
    expect(saved[0]?.hashHex).toBe(HASH);
  });

  it("anchor_failed si Bubble plante mais conserve le proof local", async () => {
    const audit = makeAudit({ headHash: HASH, entriesCount: 5 });
    const anchor: AuditAnchorClient = {
      publishAuditHash: vi.fn(() => Promise.reject(new Error("502 Bad Gateway"))),
    };
    const { store, saved } = makeStore();
    const pub = new TimestampPublisher({
      client: new InMemoryOtsClient(),
      store,
      audit,
      anchor,
    });
    const r = await pub.tick();
    expect(r.status).toBe("anchor_failed");
    if (r.status === "anchor_failed") {
      expect(r.error).toContain("502");
    }
    // Critical : le proof a quand même été sauvé localement
    expect(saved).toHaveLength(1);
  });

  it("publishAuditHash reçoit headHash + entries_count + published_at = ots submittedAt", async () => {
    const audit = makeAudit({ headHash: HASH, entriesCount: 10 });
    const publishAuditHash = vi.fn(() => Promise.resolve({}));
    const anchor: AuditAnchorClient = { publishAuditHash };
    const { store } = makeStore();
    const pub = new TimestampPublisher({
      client: new InMemoryOtsClient(),
      store,
      audit,
      anchor,
    });
    await pub.tick();
    expect(publishAuditHash).toHaveBeenCalledOnce();
    const calls = publishAuditHash.mock.calls as unknown as Array<
      [{ chain_head_hash: string; entries_count: number; published_at: string }]
    >;
    const arg = calls[0]![0];
    expect(arg.chain_head_hash).toBe(HASH);
    expect(arg.entries_count).toBe(10);
    expect(arg.published_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
