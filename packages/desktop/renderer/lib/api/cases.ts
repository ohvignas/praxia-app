// Actual server response shape — from packages/server/src/api/v1/praxia/types.ts
//
//   GET /v1/cases  →  CaseListResponse = { data: CaseSummary[]; next_cursor: string | null }
//
//   interface CaseSummary {
//     id: string;            // UUID
//     reference: string;     // e.g. "DOSS-4521" — user-visible ref
//     client_name: string;   // e.g. "Rousseau, Jean"
//     matter: string;        // e.g. "Dossier client" (currently always the default)
//     sensitivity: "low" | "medium" | "high" | "max";
//     jurisdiction_id: string | null;  // JurisdictionId from @praxia/legal-knowledge, or null
//     created_at: string;    // ISO-8601 date string
//     pieces_count: number;  // count of documents from on-disk manifest
//   }
//
// Fields present in CaseFixture but NOT in CaseSummary, and how they are derived:
//   - initials   → first letter of each word in client_name, up to 2 chars, uppercased
//   - tone       → always "primary" (no tone info in the DTO)
//   - ref        → mapped from `reference`
//   - pieces     → mapped from pieces_count
//   - status     → muted/Clock/"—" (no status info yet)
//   - updated    → derived from created_at as a relative label
//   - title      → falls back to client_name
//   - jurisdiction → jurisdiction_id if present, else undefined
//   - statusDetail, counts → undefined (not in DTO)

import { Clock, Check, X, FileWarning } from "lucide-react";
import type { CaseFixture } from "@/lib/fixtures/cases";
import type { PieceFixture } from "@/lib/fixtures/case-pieces";
import {
  normalizeCaseWorkflowStatus,
  type CaseWorkflowStatus,
} from "@/lib/cases/workflow-status";
import { apiFetch, ApiError, resolveBridge } from "./client";
import type { ConflictHit } from "./conflicts";
import { formatRelativeFr } from "@/lib/format-date-fr";
import { formatBytes } from "../../../electron/format-units";

// Number of pages — server renders pages with poppler (works for scanned PDFs).
export async function fetchCaseDocumentPageCount(id: string, documentId: string): Promise<number> {
  const r = await apiFetch<{ pages: number }>(`/v1/cases/${id}/documents/${documentId}/page-count`);
  return r.pages;
}

// One page rendered to PNG by the server. Fetched with the bearer header, so the
// token never leaks into an <img src>/URL.
export async function fetchCaseDocumentPageImage(
  id: string,
  documentId: string,
  page: number,
): Promise<Blob> {
  const { baseUrl, token } = await resolveBridge();
  const res = await fetch(`${baseUrl}/v1/cases/${id}/documents/${documentId}/page/${page}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${res.statusText}`);
  return res.blob();
}

export type CaseClientRole = "demandeur" | "defendeur" | "autre";

export interface CaseDto {
  id: string;
  client_id?: string | null;
  reference: string;
  client_name: string;
  matter: string;
  sensitivity: "low" | "medium" | "high" | "max";
  jurisdiction_id: string | null;
  client_role?: CaseClientRole | null;
  opposing_party?: string | null;
  court?: string | null;
  opposing_counsel?: string | null;
  closed_at?: string | null;
  closure_reason?: string | null;
  retain_until?: string | null;
  conflict_checked_at?: string | null;
  conflict_hits?: ConflictHit[] | null;
  workflow_status?: CaseWorkflowStatus;
  created_at: string;
  pieces_count: number;
}

// Server shape — packages/server CaseDocumentSummary.
export interface CaseDocumentDto {
  id: string;
  case_id: string;
  name: string;
  size_bytes: number;
  sha256: string;
  status: "queued" | "converting" | "chunking" | "indexing" | "indexed" | "failed" | "cancelled";
  created_at: string;
  source_root_name: string;
  source_relative_path: string;
  normalized_path: string | null;
  normalization_engine: string | null;
  metadata_path: string | null;
  error: string | null;
  indexed_at: string | null;
  /** Passages de texte indexés ; 0 = aucun texte lisible ; absent/null = inconnu. */
  chunk_count?: number | null;
  /** Numéro de pièce dans l'affaire (≥ 1). */
  piece_number?: number;
  /** Intitulé de la pièce. */
  piece_label?: string;
}

export interface CasesListResponse {
  data: readonly CaseDto[];
  next_cursor: string | null;
}

export async function listCases(): Promise<CasesListResponse> {
  return apiFetch<CasesListResponse>("/v1/cases");
}

// POST /v1/cases — body validated server-side by CaseCreateRequest (strict):
//   reference     (string, 1–64, required)
//   client_name   (string, 1–255, required)
//   jurisdiction_id (JurisdictionId | null, optional)
//   matter        (string, optional) — defaults server-side to "" when omitted
//   client_role / opposing_party / court (optional) — partie représentée, partie adverse, juridiction saisie
// `sensitivity` is set server-side and is NOT accepted here.
export interface CreateCaseInput {
  reference: string;
  client_name: string;
  matter?: string | undefined;
  jurisdiction_id?: string | null;
  client_id?: string;
  client_role?: CaseClientRole | null;
  opposing_party?: string | null;
  court?: string | null;
  opposing_counsel?: string | null;
  /** Résultat du contrôle des conflits fait à la saisie. */
  conflict_checked_at?: string;
  conflict_hits?: ConflictHit[];
}

export async function createCase(input: CreateCaseInput): Promise<CaseDto> {
  return apiFetch<CaseDto>("/v1/cases", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getCase(id: string): Promise<CaseDto> {
  return apiFetch<CaseDto>(`/v1/cases/${id}`);
}

export interface UpdateCaseInput {
  reference: string;
  client_name: string;
  matter: string;
  jurisdiction_id?: string | null;
  client_role?: CaseClientRole | null;
  opposing_party?: string | null;
  court?: string | null;
  opposing_counsel?: string | null;
}

export async function updateCase(id: string, input: UpdateCaseInput): Promise<CaseDto> {
  return apiFetch<CaseDto>(`/v1/cases/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function updateCaseWorkflowStatus(
  caseId: string,
  workflow_status: CaseWorkflowStatus,
  closure?: { closure_reason?: string; retain_until?: string },
): Promise<CaseDto> {
  return apiFetch<CaseDto>(`/v1/cases/${caseId}`, {
    method: "PATCH",
    body: JSON.stringify({ workflow_status, ...closure }),
  });
}

export async function deleteCase(id: string): Promise<{ removed: true }> {
  return apiFetch<{ removed: true }>(`/v1/cases/${id}`, { method: "DELETE" });
}

export async function listCaseDocuments(
  id: string,
): Promise<{ data: readonly CaseDocumentDto[] }> {
  return apiFetch<{ data: readonly CaseDocumentDto[] }>(`/v1/cases/${id}/documents`);
}

// Server shape — packages/server CaseDocumentContentResponse. `content` is the
// REAL normalized markdown produced at import time (Docling / pdftotext → MD),
// read from the per-document sidecar. Empty string when no normalized text
// exists yet (still processing, or a legacy entry).
export interface CaseDocumentContentDto {
  documentId: string;
  format: "markdown";
  content: string;
  truncated: boolean;
}

// GET /v1/cases/:id/documents/:documentId/content
export async function getCaseDocumentContent(
  id: string,
  documentId: string,
): Promise<CaseDocumentContentDto> {
  return apiFetch<CaseDocumentContentDto>(
    `/v1/cases/${id}/documents/${documentId}/content`,
  );
}

// POST /v1/cases/:id/documents/import — body { source_paths, import_grant }.
// The native picker (window.praxia.pickCaseDocuments) supplies both. Returns the
// refreshed document list. See packages/server CaseDocumentImportRequest.
export async function importCaseDocuments(
  id: string,
  input: { sourcePaths: readonly string[]; importGrant: string },
): Promise<{ data: readonly CaseDocumentDto[] }> {
  return apiFetch<{ data: readonly CaseDocumentDto[] }>(`/v1/cases/${id}/documents/import`, {
    method: "POST",
    body: JSON.stringify({
      source_paths: input.sourcePaths,
      import_grant: input.importGrant,
    }),
  });
}

// POST /v1/cases/:id/documents/upload — raw bytes of ONE file, name in header.
// Browser path (no native picker): sends the File body as application/octet-stream.
// Returns the refreshed document list. See packages/server handleUploadCaseDocument.
export async function uploadCaseDocument(
  id: string,
  file: File,
): Promise<{ data: readonly CaseDocumentDto[] }> {
  return apiFetch<{ data: readonly CaseDocumentDto[] }>(
    `/v1/cases/${id}/documents/upload`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Praxia-Filename": encodeURIComponent(file.name),
      },
      body: file,
    },
  );
}

// DELETE /v1/cases/:id/documents/:documentId — returns { removed: true }.
export async function deleteCaseDocument(
  id: string,
  documentId: string,
): Promise<{ removed: true }> {
  return apiFetch<{ removed: true }>(`/v1/cases/${id}/documents/${documentId}`, {
    method: "DELETE",
  });
}

// Server ingestion-status shape — from packages/server CaseIngestionStatus.
export interface CaseIngestionStatus {
  total: number;
  queued: number;
  converting: number;
  chunking: number;
  indexing: number;
  indexed: number;
  failed: number;
  cancelled: number;
}

// GET /v1/cases/:id/ingestion-status — counts of docs by ingestion stage.
export async function getCaseIngestionStatus(id: string): Promise<CaseIngestionStatus> {
  return apiFetch<CaseIngestionStatus>(`/v1/cases/${id}/ingestion-status`);
}

/** True while any document is still being processed (not indexed/failed/cancelled). */
export function isIngestionInProgress(status: CaseIngestionStatus): boolean {
  return status.queued + status.converting + status.chunking + status.indexing > 0;
}

/** Derive initials from a name: first letter of each word, max 2 chars uppercased. */
function deriveInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** Format ISO-8601 date as a short relative label for the "updated" column. */
function relativeDate(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 1) return "à l'instant";
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return days === 1 ? "il y a 1 jour" : `il y a ${days} jours`;
  const weeks = Math.floor(days / 7);
  return weeks === 1 ? "il y a 1 semaine" : `il y a ${weeks} semaines`;
}

export function mapCaseDtoToFixture(dto: CaseDto): CaseFixture {
  const fixture: CaseFixture = {
    // Route param: stable id. Was dto.reference, which can contain '/' (e.g.
    // "2024/0190") and broke /cases/:id navigation with a 404.
    id: dto.id,
    client: dto.client_name,
    initials: deriveInitials(dto.client_name),
    tone: "primary",
    ref: dto.reference,
    matter: dto.matter,
    pieces: dto.pieces_count,
    status: { tone: "muted", icon: Clock, label: "-" },
    updated: relativeDate(dto.created_at),
    title: dto.client_name,
    workflow_status: normalizeCaseWorkflowStatus(dto.workflow_status),
    created_at: dto.created_at,
    ...(dto.closed_at ? { closed_at: dto.closed_at } : {}),
  };
  // exactOptionalPropertyTypes: only set the optional field when it has a value
  if (dto.jurisdiction_id !== null) {
    fixture.jurisdiction = dto.jurisdiction_id;
  }
  if (dto.client_id) {
    fixture.client_id = dto.client_id;
  }
  if (dto.client_role) fixture.client_role = dto.client_role;
  if (dto.opposing_party) fixture.opposing_party = dto.opposing_party;
  if (dto.opposing_counsel) fixture.opposing_counsel = dto.opposing_counsel;
  if (dto.court) fixture.court = dto.court;
  return fixture;
}

/** File extension from a name, uppercased (e.g. "rapport.pdf" → "PDF"), or "-". */
function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "-";
  return name.slice(dot + 1).toUpperCase();
}

/** Derive the table "category" badge from the indexing status. */
function statusCategory(
  status: CaseDocumentDto["status"],
): PieceFixture["category"] {
  switch (status) {
    case "indexed":
      return { tone: "success", icon: Check, label: "Prête" };
    case "failed":
      return { tone: "error", icon: X, label: "Échec" };
    case "cancelled":
      return { tone: "muted", icon: X, label: "Annulé" };
    default:
      return { tone: "info", icon: Clock, label: "En cours" };
  }
}

export function mapDocumentDtoToPiece(dto: CaseDocumentDto): PieceFixture {
  // Indexée sans un seul passage de texte (scan sans OCR utile) : l'assistant n'a rien à lire.
  const noReadableText = dto.status === "indexed" && dto.chunk_count === 0;
  return {
    docId: dto.id,
    name: dto.name,
    type: fileExtension(dto.name),
    volume: formatBytes(dto.size_bytes),
    category: noReadableText
      ? { tone: "warning", icon: FileWarning, label: "Aucun texte lisible" }
      : statusCategory(dto.status),
    noReadableText,
    indexedAt: formatRelativeFr(dto.indexed_at ?? dto.created_at, new Date()),
    status: dto.status,
    error: dto.error,
    createdAt: dto.created_at,
    ...(dto.piece_number !== undefined && dto.piece_number > 0 ? { pieceNumber: dto.piece_number } : {}),
    ...(dto.piece_label ? { pieceLabel: dto.piece_label } : {}),
  };
}

// PATCH /v1/cases/:id/documents/:documentId — numéro et/ou intitulé d'une pièce.
export async function updateCasePiece(
  id: string,
  documentId: string,
  input: { pieceNumber?: number; pieceLabel?: string },
): Promise<CaseDocumentDto> {
  return apiFetch<CaseDocumentDto>(`/v1/cases/${id}/documents/${documentId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

// PUT /v1/cases/:id/documents/order — renumérote 1..n dans l'ordre donné.
export async function reorderCasePieces(
  id: string,
  order: readonly string[],
): Promise<{ data: readonly CaseDocumentDto[] }> {
  return apiFetch<{ data: readonly CaseDocumentDto[] }>(`/v1/cases/${id}/documents/order`, {
    method: "PUT",
    body: JSON.stringify({ order }),
  });
}

// POST /v1/cases/:id/documents/:documentId/retry — re-queue a failed/stuck doc.
export async function retryCaseDocument(
  id: string,
  documentId: string,
): Promise<{ requeued: boolean }> {
  return apiFetch<{ requeued: boolean }>(
    `/v1/cases/${id}/documents/${documentId}/retry`,
    { method: "POST" },
  );
}
