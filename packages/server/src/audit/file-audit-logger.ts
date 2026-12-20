import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { computeEntryHash, type AuditHashable } from "@praxia/audit";

import type { ServerAuditLogger } from "../api/v1/openai/handler-context.js";

export function makeFileAuditLogger(storageDir: string): ServerAuditLogger {
  const filePath = join(storageDir, "audit.jsonl");
  let writeChain: Promise<unknown> = Promise.resolve();
  let lastEntryHash: string | null | undefined;

  return {
    log: (entry) => {
      const next = writeChain.then(async () => {
        await mkdir(storageDir, { recursive: true });
        if (lastEntryHash === undefined) {
          lastEntryHash = await readLastEntryHash(filePath);
        }
        const hashable = normalizeAuditEntry(entry);
        const prevLogHash = lastEntryHash;
        const entryHash = computeEntryHash(prevLogHash, hashable);
        lastEntryHash = entryHash;
        await appendFile(
          filePath,
          `${JSON.stringify({
            id: randomUUID(),
            prev_log_hash: prevLogHash,
            entry_hash: entryHash,
            ...hashable,
            synced_to_cloud: false,
          })}\n`,
          "utf8",
        );
      });
      writeChain = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
  };
}

async function readLastEntryHash(filePath: string): Promise<string | null> {
  try {
    const lines = (await readFile(filePath, "utf8")).trim().split("\n").filter(Boolean);
    const lastLine = lines.at(-1);
    if (!lastLine) return null;
    const parsed = JSON.parse(lastLine) as { entry_hash?: unknown };
    return typeof parsed.entry_hash === "string" ? parsed.entry_hash : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function normalizeAuditEntry(entry: Parameters<ServerAuditLogger["log"]>[0]): AuditHashable {
  return {
    timestamp: new Date().toISOString(),
    user_id: entry.user_id,
    case_file_id: entry.case_file_id ?? null,
    workspace_id: null,
    thread_id: null,
    message_id: null,
    action_type: entry.action_type,
    llm_model_id: entry.llm_model_id ?? null,
    routing_decision: entry.routing_decision,
    routing_reason: entry.routing_reason ?? null,
    sensitivity_used: null,
    tokens_in: entry.tokens_in,
    tokens_out: entry.tokens_out,
    duration_ms: entry.duration_ms,
    status: entry.status,
    override_justification: null,
    pii_detected_count: entry.pii_detected_count,
    pii_blocked_count: 0,
    prompt_excerpt: null,
    response_excerpt: null,
    prompt_hash: null,
    cost_eur: null,
    client_version: null,
  };
}
