import { describe, expect, it } from "vitest";

import { AuditLogger } from "../src/audit-logger.js";
import { GENESIS_PREV_HASH, computeEntryHash } from "../src/merkle-chain.js";

import { makeMockPrisma } from "./_mock-prisma.js";

describe("AuditLogger.log", () => {
  it("creates the first entry with prev_log_hash=null and correct entry_hash", async () => {
    const { prisma, rows } = makeMockPrisma();
    const logger = new AuditLogger(prisma);

    const row = await logger.log({ user_id: 1, action_type: "chat" });

    expect(row.prev_log_hash).toBeNull();
    expect(row.entry_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.entry_hash).toBe(row.entry_hash);
  });

  it("chains the second entry with prev = first.entry_hash", async () => {
    const { prisma, rows } = makeMockPrisma();
    const logger = new AuditLogger(prisma);

    const first = await logger.log({ user_id: 1, action_type: "chat" });
    await new Promise((r) => setTimeout(r, 5));
    const second = await logger.log({ user_id: 1, action_type: "config_change" });

    expect(second.prev_log_hash).toBe(first.entry_hash);
    expect(second.entry_hash).not.toBe(first.entry_hash);
    expect(rows).toHaveLength(2);
  });

  it("fills defaults (status=success, pii counts=0, optional fields=null)", async () => {
    const { prisma } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    const row = await logger.log({ action_type: "config_change" });
    expect(row.status).toBe("success");
    expect(row.pii_detected_count).toBe(0);
    expect(row.pii_blocked_count).toBe(0);
    expect(row.user_id).toBeNull();
  });

  it("uses GENESIS marker semantics: computed hash matches manual computation", async () => {
    const { prisma } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    const row = await logger.log({ user_id: 42, action_type: "auth", status: "success" });
    const manual = computeEntryHash(GENESIS_PREV_HASH, {
      timestamp: row.timestamp,
      user_id: 42,
      case_file_id: null,
      workspace_id: null,
      thread_id: null,
      message_id: null,
      action_type: "auth",
      llm_model_id: null,
      routing_decision: null,
      routing_reason: null,
      sensitivity_used: null,
      tokens_in: null,
      tokens_out: null,
      duration_ms: null,
      status: "success",
      override_justification: null,
      pii_detected_count: 0,
      pii_blocked_count: 0,
      prompt_excerpt: null,
      response_excerpt: null,
      prompt_hash: null,
      cost_eur: null,
      client_version: null,
    });
    expect(row.entry_hash).toBe(manual);
  });

  it("serializes concurrent log() calls — no race on prev_log_hash", async () => {
    const { prisma, rows } = makeMockPrisma();
    const logger = new AuditLogger(prisma);

    await Promise.all(
      Array.from({ length: 5 }, (_, i) => logger.log({ user_id: i, action_type: "chat" })),
    );

    expect(rows).toHaveLength(5);
    // Les rows sont stockées dans l'ordre d'insertion (timestamps potentiellement
    // identiques en ms, mais ordering par insertion).
    for (let i = 1; i < rows.length; i++) {
      const [previous, current] = [rows[i - 1], rows[i]];
      expect(current?.prev_log_hash).toBe(previous?.entry_hash);
    }
  });
});
