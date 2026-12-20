// Types & schémas Zod des endpoints Praxia-specific (§17.3).
import { z } from "zod";
import { ConflictHitSchema, MAX_CONFLICT_HITS, type ConflictHit } from "./conflicts/types.js";
import { JurisdictionIdSchema, type JurisdictionId } from "@praxia/legal-knowledge";

// ---- Cases -------------------------------------------------------

export const Sensitivity = z.enum(["low", "medium", "high", "max"]);
export type Sensitivity = z.infer<typeof Sensitivity>;

export const CaseClientRole = z.enum(["demandeur", "defendeur", "autre"]);
export type CaseClientRole = z.infer<typeof CaseClientRole>;

export const CaseCreateRequest = z
  .object({
    reference: z.string().min(1).max(64),
    client_name: z.string().min(1).max(255),
    matter: z.string().min(1).max(255).optional(),
    jurisdiction_id: JurisdictionIdSchema.nullish(),
    client_role: CaseClientRole.nullish(),
    opposing_party: z.string().trim().min(1).max(255).nullish(),
    court: z.string().trim().min(1).max(255).nullish(),
    opposing_counsel: z.string().trim().max(255).nullish(),
    // Résultat du contrôle des conflits fait à la saisie (mémorisé sur l'affaire).
    conflict_checked_at: z.string().datetime().optional(),
    conflict_hits: z.array(ConflictHitSchema).max(MAX_CONFLICT_HITS).optional(),
    // Client PK = TEXT (UUID à la création, slugs seed `seed-client-*`).
    client_id: z.string().trim().min(1).max(120).optional(),
  })
  .strict()
  .transform((input) => ({
    ...input,
    jurisdiction_id: input.jurisdiction_id ?? null,
    ...(input.opposing_counsel !== undefined ? { opposing_counsel: input.opposing_counsel || null } : {}),
    matter: input.matter ?? "",
    sensitivity: "medium" as const,
  }));
export type CaseCreateRequestBody = z.input<typeof CaseCreateRequest>;
export type CaseCreateRequest = z.output<typeof CaseCreateRequest>;

export interface CaseSummary {
  id: string;
  client_id?: string | null;
  reference: string;
  client_name: string;
  matter: string;
  sensitivity: Sensitivity;
  jurisdiction_id: JurisdictionId | null;
  client_role: CaseClientRole | null;
  opposing_party: string | null;
  court: string | null;
  opposing_counsel: string | null;
  closed_at: string | null;
  closure_reason: string | null;
  retain_until: string | null;
  conflict_checked_at: string | null;
  conflict_hits: ConflictHit[] | null;
  workflow_status?: string;
  created_at: string;
  pieces_count: number;
}

export const CaseListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().optional(),
});
export type CaseListQuery = z.infer<typeof CaseListQuery>;

export interface CaseListResponse {
  data: CaseSummary[];
  next_cursor: string | null;
}

export const CaseWorkflowStatus = z.enum(["intake", "active", "waiting", "hearing", "closed"]);
export type CaseWorkflowStatus = z.infer<typeof CaseWorkflowStatus>;

export const CaseUpdateRequest = z
  .object({
    reference: z.string().min(1).max(64).optional(),
    client_name: z.string().min(1).max(255).optional(),
    matter: z.string().max(255).optional(),
    jurisdiction_id: JurisdictionIdSchema.nullish().optional(),
    client_role: CaseClientRole.nullish().optional(),
    opposing_party: z.string().trim().max(255).nullish().optional(),
    court: z.string().trim().max(255).nullish().optional(),
    opposing_counsel: z.string().trim().max(255).nullish().optional(),
    workflow_status: CaseWorkflowStatus.optional(),
    /** Clôture : motif libre et date de conservation (AAAA-MM-JJ), seulement avec workflow_status « closed ». */
    closure_reason: z.string().trim().max(500).optional(),
    retain_until: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((v) => {
        const d = new Date(`${v}T00:00:00Z`);
        return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
      }, "invalid date")
      .optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    const hasWorkflow = input.workflow_status !== undefined;
    if (
      (input.closure_reason !== undefined || input.retain_until !== undefined) &&
      input.workflow_status !== "closed"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "closure_reason and retain_until require workflow_status closed",
      });
    }
    const hasMeta =
      input.reference !== undefined ||
      input.client_name !== undefined ||
      input.matter !== undefined ||
      input.jurisdiction_id !== undefined ||
      input.client_role !== undefined ||
      input.opposing_party !== undefined ||
      input.court !== undefined ||
      input.opposing_counsel !== undefined;
    if (!hasWorkflow && !hasMeta) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "at least one field required" });
    }
    if (
      hasMeta &&
      (input.reference === undefined || input.client_name === undefined || input.matter === undefined)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "reference, client_name and matter are required together",
      });
    }
  })
  .transform((input) => ({
    ...input,
    ...(input.jurisdiction_id !== undefined
      ? { jurisdiction_id: input.jurisdiction_id ?? null }
      : {}),
    ...(input.client_role !== undefined ? { client_role: input.client_role ?? null } : {}),
    ...(input.opposing_party !== undefined ? { opposing_party: input.opposing_party || null } : {}),
    ...(input.court !== undefined ? { court: input.court || null } : {}),
    ...(input.opposing_counsel !== undefined ? { opposing_counsel: input.opposing_counsel || null } : {}),
  }));
export type CaseUpdateRequest = z.output<typeof CaseUpdateRequest>;

// ---- Case documents ---------------------------------------------

export const CaseDocumentImportRequest = z.object({
  source_paths: z.array(z.string().min(1)).min(1),
  import_grant: z.string().min(20),
});
export type CaseDocumentImportRequest = z.infer<typeof CaseDocumentImportRequest>;

export type CaseDocumentStatus = "queued" | "converting" | "chunking" | "indexing" | "indexed" | "failed" | "cancelled";

export interface CaseDocumentSummary {
  id: string;
  case_id: string;
  name: string;
  size_bytes: number;
  sha256: string;
  status: CaseDocumentStatus;
  created_at: string;
  source_root_name: string;
  source_relative_path: string;
  normalized_path: string | null;
  normalization_engine: string | null;
  metadata_path: string | null;
  /** Failure reason when status === "failed" (else null). */
  error: string | null;
  /** ISO timestamp when indexing finished (else null). */
  indexed_at: string | null;
  /** Passages de texte indexés ; 0 = aucun texte lisible ; null = inconnu. */
  chunk_count: number | null;
  /** Numéro de pièce dans l'affaire (≥ 1). */
  piece_number: number;
  /** Intitulé de la pièce (défaut : nom du fichier sans extension). */
  piece_label: string;
}

export const PieceUpdateRequest = z
  .object({
    pieceNumber: z.number().int().min(1).max(100_000).optional(),
    pieceLabel: z.string().max(200).optional(),
  })
  .strict()
  .refine((v) => v.pieceNumber !== undefined || v.pieceLabel !== undefined, {
    message: "pieceNumber ou pieceLabel requis",
  });
export type PieceUpdateRequest = z.infer<typeof PieceUpdateRequest>;

export const PieceReorderRequest = z.object({ order: z.array(z.string().min(1).max(128)).max(5000) }).strict();
export type PieceReorderRequest = z.infer<typeof PieceReorderRequest>;

export interface CaseDocumentListResponse {
  data: CaseDocumentSummary[];
}

export interface CaseDocumentContentResponse {
  documentId: string;
  format: "markdown";
  content: string;
  truncated: boolean;
}

// ---- Agents ------------------------------------------------------

export const AgentRunRequest = z.object({
  case_id: z.string().uuid().optional(),
  input: z.string().min(1),
  /** Surcharges d'options runtime (peuvent être ignorées). */
  options: z.record(z.unknown()).optional(),
});
export type AgentRunRequest = z.infer<typeof AgentRunRequest>;

export interface AgentRunStartedResponse {
  run_id: string;
  status: "queued" | "running";
  started_at: string;
}

export interface AgentSummary {
  id: string;
  slug: string;
  name: string;
  active: boolean;
  last_run_at: string | null;
}

// ---- Score -------------------------------------------------------

export interface ScoreResponse {
  score: number;
  computed_at: string;
  period: "day" | "week" | "month";
  breakdown: Record<string, number>;
}

// ---- Health ------------------------------------------------------

export interface HealthCheck {
  name: "ollama" | "db" | "bubble" | "audit_chain";
  status: "ok" | "degraded" | "down";
  latency_ms?: number;
  message?: string;
}

export interface HealthResponse {
  status: "ok" | "degraded" | "down";
  checks: HealthCheck[];
  generated_at: string;
  /** Présent seulement si PRAXIA_DISABLE_WEB_TOOLS=1 : contrôlé par le banc procès au démarrage. */
  web_tools?: "disabled";
}
