import { describe, expect, it } from "vitest";

import {
  GENESIS_PREV_HASH,
  canonicalJson,
  chainEntries,
  computeEntryHash,
} from "../src/merkle-chain.js";
import type { AuditHashable } from "../src/types.js";

const baseEntry: AuditHashable = {
  timestamp: "2026-05-18T10:00:00.000Z",
  user_id: 1,
  case_file_id: null,
  workspace_id: null,
  thread_id: null,
  message_id: null,
  action_type: "chat",
  llm_model_id: null,
  routing_decision: "local",
  routing_reason: null,
  sensitivity_used: "medium",
  tokens_in: 100,
  tokens_out: 200,
  duration_ms: 1200,
  status: "success",
  override_justification: null,
  pii_detected_count: 0,
  pii_blocked_count: 0,
  prompt_excerpt: "test",
  response_excerpt: null,
  prompt_hash: null,
  cost_eur: null,
  client_version: "0.1.0",
};

describe("canonicalJson", () => {
  it("returns the same output regardless of key order in input", () => {
    const a = canonicalJson({ a: 1, b: 2, c: { x: 1, y: 2 } });
    const b = canonicalJson({ c: { y: 2, x: 1 }, b: 2, a: 1 });
    expect(a).toBe(b);
  });

  it("preserves null values", () => {
    expect(canonicalJson({ a: null })).toBe('{"a":null}');
  });

  it("omits undefined values", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it("handles nested arrays", () => {
    expect(canonicalJson({ a: [3, 1, { z: 0 }] })).toBe('{"a":[3,1,{"z":0}]}');
  });
});

describe("computeEntryHash", () => {
  it("produces a 64-char hex sha256", () => {
    const h = computeEntryHash(null, baseEntry);
    expect(h).toMatch(/^[a-f0-9]{64}$/);
  });

  it("is deterministic — same input → same output", () => {
    const h1 = computeEntryHash(null, baseEntry);
    const h2 = computeEntryHash(null, baseEntry);
    expect(h1).toBe(h2);
  });

  it("changes when ANY field in data changes", () => {
    const h1 = computeEntryHash(null, baseEntry);
    const h2 = computeEntryHash(null, { ...baseEntry, tokens_in: 101 });
    expect(h1).not.toBe(h2);
  });

  it("changes when prevHash changes", () => {
    const h1 = computeEntryHash(null, baseEntry);
    const h2 = computeEntryHash("any-other-hash", baseEntry);
    expect(h1).not.toBe(h2);
  });

  it("treats null prevHash as GENESIS marker (not arbitrary value)", () => {
    const hNull = computeEntryHash(null, baseEntry);
    const hGenesis = computeEntryHash(GENESIS_PREV_HASH, baseEntry);
    expect(hNull).toBe(hGenesis);
  });

  it("is robust to key ordering in data (canonicalization)", () => {
    const h1 = computeEntryHash(null, baseEntry);
    // Same fields but rebuilt with different key insertion order
    const rebuilt: AuditHashable = {
      client_version: "0.1.0",
      cost_eur: null,
      prompt_hash: null,
      response_excerpt: null,
      prompt_excerpt: "test",
      pii_blocked_count: 0,
      pii_detected_count: 0,
      override_justification: null,
      status: "success",
      duration_ms: 1200,
      tokens_out: 200,
      tokens_in: 100,
      sensitivity_used: "medium",
      routing_reason: null,
      routing_decision: "local",
      llm_model_id: null,
      action_type: "chat",
      message_id: null,
      thread_id: null,
      workspace_id: null,
      case_file_id: null,
      user_id: 1,
      timestamp: "2026-05-18T10:00:00.000Z",
    };
    const h2 = computeEntryHash(null, rebuilt);
    expect(h1).toBe(h2);
  });
});

describe("chainEntries", () => {
  it("chains 3 entries with proper prev_log_hash linkage", () => {
    const entries: AuditHashable[] = [
      { ...baseEntry, timestamp: "2026-05-18T10:00:00.000Z" },
      { ...baseEntry, timestamp: "2026-05-18T10:01:00.000Z" },
      { ...baseEntry, timestamp: "2026-05-18T10:02:00.000Z" },
    ];
    const chained = chainEntries(entries);
    expect(chained).toHaveLength(3);
    expect(chained[0]?.prev_log_hash).toBeNull();
    expect(chained[1]?.prev_log_hash).toBe(chained[0]?.entry_hash);
    expect(chained[2]?.prev_log_hash).toBe(chained[1]?.entry_hash);
  });

  it("returns empty array for empty input", () => {
    const r = chainEntries([]);
    expect(r).toHaveLength(0);
  });

  it("each entry_hash is unique (no accidental collision on similar data)", () => {
    const entries: AuditHashable[] = Array.from({ length: 10 }, (_, i) => ({
      ...baseEntry,
      timestamp: `2026-05-18T10:0${i}:00.000Z`,
    }));
    const chained = chainEntries(entries);
    const hashes = chained.map((e) => e.entry_hash);
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});
