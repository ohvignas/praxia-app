import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeMockContext } from "../test-fixtures/mock-context.js";

afterEach(() => {
  delete process.env.PRAXIA_ENABLE_REAL_SECURITY;
  delete process.env.PRAXIA_DATA_DIR;
});

describe("desktop security integrations", () => {
  it("does not use zero-only PII detector when real security is enabled", async () => {
    process.env.PRAXIA_ENABLE_REAL_SECURITY = "true";
    const ctx = makeMockContext();

    const count = await ctx.pii.countPii("Jean Dupont, jean.dupont@example.com");

    expect(count).toBeGreaterThan(0);
  });

  it("writes a chained local audit log when real security storage is configured", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "praxia-security-"));
    process.env.PRAXIA_ENABLE_REAL_SECURITY = "true";
    process.env.PRAXIA_DATA_DIR = dataDir;
    const ctx = makeMockContext();

    await ctx.audit.log({
      action_type: "chat",
      user_id: 42,
      routing_decision: "local",
      pii_detected_count: 1,
      tokens_in: 12,
      tokens_out: 6,
      duration_ms: 18,
      status: "success",
      llm_model_id: "qwen2.5:7b",
    });

    const lines = (await readFile(join(dataDir, "audit", "audit.jsonl"), "utf8")).trim().split("\n");
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? "{}") as {
      entry_hash?: string;
      prev_log_hash?: string | null;
      pii_detected_count?: number;
      routing_decision?: string;
    };
    expect(entry.entry_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(entry.prev_log_hash).toBeNull();
    expect(entry.pii_detected_count).toBe(1);
    expect(entry.routing_decision).toBe("local");
  });
});
