import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFileAuditLogger } from "../../src/audit/file-audit-logger.js";

describe("makeFileAuditLogger", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-audit-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("writes one JSONL line per log call with chained hashes", async () => {
    const logger = makeFileAuditLogger(dir);
    await logger.log({
      user_id: 1,
      action_type: "chat",
      routing_decision: "local",
      tokens_in: 10,
      tokens_out: 20,
      duration_ms: 100,
      status: "success",
      pii_detected_count: 0,
    });
    await logger.log({
      user_id: 1,
      action_type: "chat",
      routing_decision: "local",
      tokens_in: 5,
      tokens_out: 8,
      duration_ms: 80,
      status: "success",
      pii_detected_count: 0,
    });
    const content = await readFile(join(dir, "audit.jsonl"), "utf8");
    const lines = content.trim().split("\n");
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0]!) as { prev_log_hash: string | null; entry_hash: string };
    const second = JSON.parse(lines[1]!) as { prev_log_hash: string | null; entry_hash: string };
    expect(first.prev_log_hash).toBeNull();
    expect(second.prev_log_hash).toBe(first.entry_hash);
  });

  it("consigne routing_decision=online et le fournisseur (routing_reason)", async () => {
    const logger = makeFileAuditLogger(dir);
    await logger.log({
      user_id: 1,
      action_type: "chat",
      routing_decision: "online",
      routing_reason: "openrouter",
      tokens_in: 1,
      tokens_out: 1,
      duration_ms: 1,
      status: "success",
      pii_detected_count: 0,
    });
    const row = JSON.parse((await readFile(join(dir, "audit.jsonl"), "utf8")).trim()) as {
      routing_decision: string;
      routing_reason: string | null;
    };
    expect(row.routing_decision).toBe("online");
    expect(row.routing_reason).toBe("openrouter");
  });

  it("preserve case_file_id and document_upload in the JSONL row", async () => {
    const logger = makeFileAuditLogger(dir);
    await logger.log({
      action_type: "document_upload",
      user_id: 1,
      case_file_id: "case_test",
      routing_decision: "local",
      pii_detected_count: 0,
      tokens_in: null,
      tokens_out: null,
      duration_ms: null,
      status: "success",
    });
    const raw = await readFile(join(dir, "audit.jsonl"), "utf8");
    const row = JSON.parse(raw.trim()) as {
      case_file_id: string | null;
      action_type: string;
      prev_log_hash: string | null;
    };
    expect(row.case_file_id).toBe("case_test");
    expect(row.action_type).toBe("document_upload");
    expect(row.prev_log_hash === null || typeof row.prev_log_hash === "string").toBe(true);
  });
});
