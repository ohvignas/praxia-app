// Vérifie l'intégrité de la chaîne audit_log en recalculant chaque hash
// et en comparant avec la valeur stockée.
//
// Algo (O(n) en mémoire, O(n) hash computations) :
//   prev = null
//   for each row in DB ordered by timestamp ASC:
//     - vérifier que row.prev_log_hash === prev (sinon chain_break)
//     - recalculer expected_hash via computeEntryHash(prev, row hashable fields)
//     - vérifier que row.entry_hash === expected_hash (sinon entry_hash_mismatch)
//     - prev = row.entry_hash
//   ok
import type { PrismaClientLike } from "./audit-logger.js";
import { computeEntryHash } from "./merkle-chain.js";
import type { AuditHashable, AuditLogRow, VerifyResult } from "./types.js";

export async function verifyChain(prisma: PrismaClientLike): Promise<VerifyResult> {
  const rows = await prisma.audit_log.findMany({ orderBy: { timestamp: "asc" } });

  let prev: string | null = null;
  let checked = 0;
  for (const row of rows) {
    checked++;
    // 1. Vérifier le chaînage prev_log_hash
    if ((row.prev_log_hash ?? null) !== prev) {
      return {
        ok: false,
        checked,
        failedId: row.id,
        reason: prev === null ? "missing_genesis" : "chain_break",
        expected: prev,
        actual: row.prev_log_hash,
      };
    }
    // 2. Recalculer l'entry_hash
    const hashable = pickHashable(row);
    const expected = computeEntryHash(prev, hashable);
    if (row.entry_hash !== expected) {
      return {
        ok: false,
        checked,
        failedId: row.id,
        reason: "entry_hash_mismatch",
        expected,
        actual: row.entry_hash,
      };
    }
    prev = row.entry_hash;
  }

  return { ok: true, checked };
}

/** Extrait du `row` les champs qui rentrent dans le hash (= AuditHashable). */
function pickHashable(row: AuditLogRow): AuditHashable {
  return {
    timestamp: row.timestamp,
    user_id: row.user_id,
    case_file_id: row.case_file_id,
    workspace_id: row.workspace_id,
    thread_id: row.thread_id,
    message_id: row.message_id,
    action_type: row.action_type,
    llm_model_id: row.llm_model_id,
    routing_decision: row.routing_decision,
    routing_reason: row.routing_reason,
    sensitivity_used: row.sensitivity_used,
    tokens_in: row.tokens_in,
    tokens_out: row.tokens_out,
    duration_ms: row.duration_ms,
    status: row.status,
    override_justification: row.override_justification,
    pii_detected_count: row.pii_detected_count,
    pii_blocked_count: row.pii_blocked_count,
    prompt_excerpt: row.prompt_excerpt,
    response_excerpt: row.response_excerpt,
    prompt_hash: row.prompt_hash,
    cost_eur: row.cost_eur,
    client_version: row.client_version,
  };
}
