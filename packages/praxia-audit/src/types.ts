// Types publics du module @praxia/audit.
//
// Cohérent avec le modèle Prisma `audit_log` (cf packages/server/prisma/schema.prisma)
// mais en types plats côté API (pas de couplage direct au type Prisma généré).

/** Type d'action loggée. Aligné avec design doc §7.5. */
export type AuditActionType =
  | "chat"
  | "rag_query"
  | "web_search"
  | "web_scrape"
  | "document_upload"
  | "doc_export"
  | "agent_run"
  | "config_change"
  | "firewall_block"
  | "auth";

/** Décision de routing (alignée firewall + LLM router). */
export type RoutingDecision =
  | "local"
  | "online"
  | "web_n1_legal_source"
  | "web_n2_search_api"
  | "web_n3_scrape_url"
  | "blocked";

/** Statut final de l'opération auditée ; « cancelled » : génération arrêtée par l'utilisateur. */
export type AuditStatus = "success" | "error" | "blocked" | "override" | "cancelled";

/** Niveau de sensibilité du dossier au moment de l'action. */
export type Sensitivity = "low" | "medium" | "high" | "max";

/**
 * Données métier d'une entrée d'audit, FOURNIES par le caller.
 * Le logger ajoutera les champs calculés : id, timestamp, prev_log_hash, entry_hash.
 */
export interface AuditEntryInput {
  user_id?: number | null;
  case_file_id?: string | null;
  workspace_id?: number | null;
  thread_id?: number | null;
  message_id?: number | null;
  action_type: AuditActionType;
  llm_model_id?: string | null;
  routing_decision?: RoutingDecision | null;
  routing_reason?: string | null;
  sensitivity_used?: Sensitivity | null;
  tokens_in?: number | null;
  tokens_out?: number | null;
  duration_ms?: number | null;
  status?: AuditStatus;
  override_justification?: string | null;
  pii_detected_count?: number;
  pii_blocked_count?: number;
  prompt_excerpt?: string | null;
  response_excerpt?: string | null;
  prompt_hash?: string | null;
  cost_eur?: number | null;
  client_version?: string | null;
}

/**
 * Données canonicalisées qui rentrent dans le calcul de `entry_hash`.
 *
 * IMPORTANT : Tout ce qui est inclus ici sera vérifié par `verify-chain`.
 * Les champs `id`, `synced_to_cloud`, `synced_at` ne sont PAS dans le hash
 * (mutables côté sync, indépendants de l'intégrité).
 */
export interface AuditHashable {
  timestamp: string; // ISO 8601 UTC
  user_id: number | null;
  case_file_id: string | null;
  workspace_id: number | null;
  thread_id: number | null;
  message_id: number | null;
  action_type: AuditActionType;
  llm_model_id: string | null;
  routing_decision: RoutingDecision | null;
  routing_reason: string | null;
  sensitivity_used: Sensitivity | null;
  tokens_in: number | null;
  tokens_out: number | null;
  duration_ms: number | null;
  status: AuditStatus;
  override_justification: string | null;
  pii_detected_count: number;
  pii_blocked_count: number;
  prompt_excerpt: string | null;
  response_excerpt: string | null;
  prompt_hash: string | null;
  cost_eur: number | null;
  client_version: string | null;
}

/**
 * Une entrée complète telle qu'écrite en DB.
 * `entry_hash` est calculé par le logger, JAMAIS fourni par le caller.
 */
export interface AuditLogRow extends AuditHashable {
  id: string;
  prev_log_hash: string | null;
  entry_hash: string;
}

/** Résultat de `verifyChain()`. */
export type VerifyResult =
  | { ok: true; checked: number }
  | {
      ok: false;
      checked: number;
      failedId: string;
      reason:
        | "prev_hash_mismatch"
        | "entry_hash_mismatch"
        | "chain_break"
        | "missing_genesis";
      expected: string | null;
      actual: string | null;
    };
