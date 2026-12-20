// Handlers cases : create / list / get / audit.
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import {
  CaseDocumentImportRequest,
  CaseCreateRequest,
  CaseListQuery,
  CaseUpdateRequest,
  PieceReorderRequest,
  PieceUpdateRequest,
  type CaseDocumentContentResponse,
  type CaseDocumentSummary,
  type CaseDocumentListResponse,
  type CaseListResponse,
  type CaseSummary,
} from "../types.js";
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import type {
  importCaseDocuments} from "./documents.js";
import {
  getCaseDocumentContent,
  toResponse as documentToResponse,
  importCaseDocumentsAsync,
  listCaseDocuments,
  removeCaseDocument,
  retryCaseDocument,
  resolveCaseDocumentOriginal,
} from "./documents.js";
import { getCaseDocumentPageCount, renderCaseDocumentPage } from "./document-pages.js";
import { assignMissingPieceNumbers, readCaseDocumentManifest, updateCaseDocumentManifest } from "./manifest.js";
import { scanUploadBytes } from "./upload-scanner.js";
import type { IngestionWorker } from "./ingestion-worker.js";
import type { ImportGrantStore } from "./import-grants.js";

interface CaseDocumentsService {
  list: typeof listCaseDocuments;
  content: typeof getCaseDocumentContent;
  import: (input: Parameters<typeof importCaseDocuments>[0]) => ReturnType<typeof importCaseDocuments>;
  remove: (input: Parameters<typeof removeCaseDocument>[0]) => ReturnType<typeof removeCaseDocument>;
}

export interface CaseDocumentHandlerOptions {
  dataDir: string;
  documents?: Partial<CaseDocumentsService>;
  importGrants?: ImportGrantStore;
  ingestionWorker?: IngestionWorker;
}

export async function handleCreateCase(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<CaseSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  const parsed = CaseCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  const { client_id, ...caseInput } = parsed.data;
  const created = await ctx.cases.create({
    ...caseInput,
    cabinet_id: identity.cabinetId,
    created_by_id: identity.userId,
    ...(client_id !== undefined ? { client_id } : {}),
  });

  await ctx.audit.log({
    action_type: "config_change",
    user_id: identity.userId,
    case_file_id: created.id,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return { ok: true, status: 201, body: created };
}

async function countCaseDocuments(dataDir: string, caseId: string): Promise<number> {
  try {
    const manifest = await readCaseDocumentManifest(dataDir, caseId);
    return manifest.documents.length;
  } catch (error) {
    process.stderr.write(
      `[cases] failed to read document manifest for ${caseId}: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 0;
  }
}

export async function handleListCases(
  rawQuery: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: { dataDir: string },
): Promise<PraxiaOutcome<CaseListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  const parsed = CaseListQuery.safeParse(rawQuery ?? {});
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  const list = await ctx.cases.list({
    ...parsed.data,
    cabinet_id: identity.cabinetId,
    user_id: identity.userId,
    isAdmin: identity.isAdmin,
  });
  const data = await Promise.all(
    list.data.map(async (c) => ({ ...c, pieces_count: await countCaseDocuments(options.dataDir, c.id) })),
  );
  return { ok: true, status: 200, body: { data, next_cursor: list.next_cursor } };
}

export async function handleGetCase(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: { dataDir: string },
): Promise<PraxiaOutcome<CaseSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  if (!isSafeCaseId(caseId)) {
    return praxiaError(400, "invalid_request_error", "invalid case id");
  }

  const c = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (c === null) return praxiaError(404, "not_found", "case not found");
  // Affaire française, recherche juridique en ligne proposée sur ce poste : le détecteur de noms se charge en tâche de
  // fond, pour que la première génération ne l'attende pas. Jamais attendu ici, jamais bloquant pour l'ouverture.
  if (c.jurisdiction_id === "FR" && ctx.remoteLegalSearch && ctx.warmLegalNameDetector) {
    const warm = ctx.warmLegalNameDetector;
    void ctx.remoteLegalSearch
      .available()
      .then((proposed) => (proposed ? warm() : false))
      .catch(() => false);
  }
  const pieces_count = await countCaseDocuments(options.dataDir, caseId);
  return { ok: true, status: 200, body: { ...c, pieces_count } };
}

export async function handleUpdateCase(
  caseId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<CaseSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  const parsed = CaseUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  const { workflow_status, closure_reason, retain_until, reference, client_name, matter, jurisdiction_id, client_role, opposing_party, court, opposing_counsel } = parsed.data;
  if (retain_until !== undefined) {
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (retain_until < today) {
      return praxiaError(400, "invalid_request_error", "retain_until must not be before the closing date");
    }
  }
  const closure = {
    ...(closure_reason ? { closure_reason } : {}),
    ...(retain_until !== undefined ? { retain_until } : {}),
  };
  const isWorkflowOnly =
    workflow_status !== undefined &&
    reference === undefined &&
    client_name === undefined &&
    matter === undefined &&
    jurisdiction_id === undefined &&
    client_role === undefined &&
    opposing_party === undefined &&
    court === undefined &&
    opposing_counsel === undefined;

  let updated: Awaited<ReturnType<typeof ctx.cases.update>> = null;
  if (isWorkflowOnly) {
    if (!ctx.cases.updateWorkflowStatus) {
      return praxiaError(500, "api_error", "Case workflow update unavailable");
    }
    updated = await ctx.cases.updateWorkflowStatus({
      id: caseId,
      cabinet_id: identity.cabinetId,
      workflow_status,
      ...closure,
    });
  } else if (reference !== undefined && client_name !== undefined && matter !== undefined) {
    updated = await ctx.cases.update({
      id: caseId,
      cabinet_id: identity.cabinetId,
      reference,
      client_name,
      matter,
      jurisdiction_id: jurisdiction_id ?? null,
      ...(client_role !== undefined ? { client_role } : {}),
      ...(opposing_party !== undefined ? { opposing_party } : {}),
      ...(court !== undefined ? { court } : {}),
      ...(opposing_counsel !== undefined ? { opposing_counsel } : {}),
    });
    if (updated !== null && workflow_status !== undefined && ctx.cases.updateWorkflowStatus) {
      updated = await ctx.cases.updateWorkflowStatus({
        id: caseId,
        cabinet_id: identity.cabinetId,
        workflow_status,
        ...closure,
      });
    }
  }
  if (updated === null) return praxiaError(404, "not_found", "case not found");

  await ctx.audit.log({
    action_type: "config_change", // "case_updated" pas dans enum audit V1 — config_change suffit
    user_id: identity.userId,
    case_file_id: caseId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return { ok: true, status: 200, body: updated };
}

export async function handleDeleteCase(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ removed: true }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  const removed = await ctx.cases.delete({ id: caseId, cabinet_id: identity.cabinetId });
  if (!removed) return praxiaError(404, "not_found", "case not found");

  await ctx.audit.log({
    action_type: "config_change", // "case_deleted" pas dans enum audit V1 — config_change suffit
    user_id: identity.userId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return { ok: true, status: 200, body: { removed: true } };
}

export async function handleCaseAudit(
  caseId: string,
  limit: number,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ data: Array<Record<string, unknown>> }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  const c = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (c === null) return praxiaError(404, "not_found", "case not found");

  const data = await ctx.cases.audit({
    id: caseId,
    cabinet_id: identity.cabinetId,
    limit: Math.min(Math.max(limit, 1), 500),
  });
  return { ok: true, status: 200, body: { data } };
}

export async function handleListCaseDocuments(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<CaseDocumentListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  if (!isSafeCaseId(caseId)) {
    return praxiaError(400, "invalid_request_error", "invalid case id");
  }

  try {
    const service = options.documents?.list ?? listCaseDocuments;
    return {
      ok: true,
      status: 200,
      body: await service({
        caseId,
        cabinetId: identity.cabinetId,
        dataDir: options.dataDir,
        cases: ctx.cases,
      }),
    };
  } catch (error) {
    return documentError(error);
  }
}

export async function handleGetCaseDocumentContent(
  caseId: string,
  documentId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<CaseDocumentContentResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  if (!isSafeCaseId(caseId) || !isSafeDocumentId(documentId)) {
    return praxiaError(400, "invalid_request_error", "invalid id");
  }

  try {
    const service = options.documents?.content ?? getCaseDocumentContent;
    return {
      ok: true,
      status: 200,
      body: await service({
        caseId,
        cabinetId: identity.cabinetId,
        documentId,
        dataDir: options.dataDir,
        cases: ctx.cases,
      }),
    };
  } catch (error) {
    return documentError(error);
  }
}

export async function handleImportCaseDocuments(
  caseId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<CaseDocumentListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  if (!isSafeCaseId(caseId)) {
    return praxiaError(400, "invalid_request_error", "invalid case id");
  }
  const parsed = CaseDocumentImportRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!options.importGrants?.consume(parsed.data.import_grant, parsed.data.source_paths)) {
    return praxiaError(403, "permission_error", "document import was not authorized by the native picker");
  }

  try {
    const service = options.documents?.import;
    const args = {
      caseId,
      cabinetId: identity.cabinetId,
      sourcePaths: parsed.data.source_paths,
      dataDir: options.dataDir,
      cases: ctx.cases,
      audit: ctx.audit,
      userId: identity.userId,
    };

    let body: CaseDocumentListResponse;
    if (service) {
      body = await service(args);
    } else if (options.ingestionWorker) {
      // Async path: copy files + enqueue, return fast
      body = await importCaseDocumentsAsync(args);
      // Fire worker in background — don't await
      options.ingestionWorker.processCase(caseId).catch(() => {});
    } else {
      throw new Error("ingestion worker unavailable");
    }
    return { ok: true, status: 200, body };
  } catch (error) {
    return documentError(error);
  }
}

/**
 * Strip any path components and reject empties; keep a safe basename for display.
 * The bytes already arrived in the request body, so there is no disk-path
 * consent to enforce (unlike the native import) — we just need a sane filename.
 */
function sanitizeUploadFilename(name: string): string | null {
  // Drop directory components, path separators and control chars.
  const base = Array.from(basename(name.trim()))
    .filter((ch) => ch !== "/" && ch !== "\\" && ch.charCodeAt(0) >= 0x20)
    .join("");
  if (!base || base === "." || base === "..") return null;
  return base.slice(0, 255);
}

/**
 * Web upload: accept raw file bytes (no native picker / disk-path grant), stage
 * them to a private temp dir, then reuse the SAME ingestion pipeline as the
 * native import. This makes "Importer" work in the browser, not just Electron.
 */
export async function handleUploadCaseDocument(
  caseId: string,
  fileBuffer: Buffer,
  filename: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<CaseDocumentListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };

  if (!isSafeCaseId(caseId)) {
    return praxiaError(400, "invalid_request_error", "invalid case id");
  }
  if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
    return praxiaError(400, "invalid_request_error", "empty upload");
  }
  const safeName = sanitizeUploadFilename(filename);
  if (!safeName) {
    return praxiaError(400, "invalid_request_error", "invalid filename");
  }

  // Content scan BEFORE staging: size cap + magic-byte vs extension (anti-spoofing),
  // so a malicious or oversized file never reaches the native parsers.
  const scan = scanUploadBytes(safeName, fileBuffer.subarray(0, 16), fileBuffer.length);
  if (!scan.ok) {
    return praxiaError(400, "invalid_request_error", `fichier refusé : ${scan.reason}`);
  }

  const tmpRoot = await mkdtemp(join(tmpdir(), "praxia-upload-"));
  const tmpPath = join(tmpRoot, safeName);
  try {
    await writeFile(tmpPath, fileBuffer);
    const args = {
      caseId,
      cabinetId: identity.cabinetId,
      sourcePaths: [tmpPath],
      dataDir: options.dataDir,
      cases: ctx.cases,
      audit: ctx.audit,
      userId: identity.userId,
    };

    let body: CaseDocumentListResponse;
    const service = options.documents?.import;
    if (service) {
      body = await service(args);
    } else if (options.ingestionWorker) {
      body = await importCaseDocumentsAsync(args);
      options.ingestionWorker.processCase(caseId).catch(() => {});
    } else {
      throw new Error("ingestion worker unavailable");
    }
    return { ok: true, status: 200, body };
  } catch (error) {
    return documentError(error);
  } finally {
    await rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
  }
}

export interface CaseDocumentOriginalBytes {
  ok: true;
  status: 200;
  bytes: { data: Buffer; name: string; contentType: string };
}

/**
 * Resolve a document's original file for streaming (in-app PDF viewer). The
 * original is stored encrypted at rest (E3), so this returns decrypted bytes
 * (not an on-disk path) the transport sends directly.
 */
export async function handleGetCaseDocumentOriginal(
  caseId: string,
  documentId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<never> | CaseDocumentOriginalBytes> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };
  if (!isSafeCaseId(caseId) || !isSafeDocumentId(documentId)) {
    return praxiaError(400, "invalid_request_error", "invalid id");
  }
  try {
    const original = await resolveCaseDocumentOriginal({
      caseId,
      cabinetId: identity.cabinetId,
      documentId,
      dataDir: options.dataDir,
      cases: ctx.cases,
    });
    return {
      ok: true,
      status: 200,
      bytes: { data: original.bytes, name: original.name, contentType: original.contentType },
    };
  } catch (error) {
    return documentError(error);
  }
}

export async function handleGetCaseDocumentPageCount(
  caseId: string,
  documentId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<{ pages: number }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };
  if (!isSafeCaseId(caseId) || !isSafeDocumentId(documentId)) {
    return praxiaError(400, "invalid_request_error", "invalid id");
  }
  try {
    const body = await getCaseDocumentPageCount({
      caseId,
      cabinetId: identity.cabinetId,
      documentId,
      dataDir: options.dataDir,
      cases: ctx.cases,
    });
    return { ok: true, status: 200, body };
  } catch (error) {
    return documentError(error);
  }
}

export interface CaseDocumentPageBytes {
  ok: true;
  status: 200;
  bytes: { data: Buffer; name: string; contentType: string; cacheControl: "no-store" };
}

/**
 * Render one PDF page to PNG (server-side poppler) for the in-app viewer.
 * Returns decrypted bytes (the page cache is encrypted at rest) to be served
 * with `Cache-Control: no-store`, so no cleartext copy lands in Chromium's cache.
 */
export async function handleGetCaseDocumentPage(
  caseId: string,
  documentId: string,
  page: number,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<never> | CaseDocumentPageBytes> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };
  if (!isSafeCaseId(caseId) || !isSafeDocumentId(documentId)) {
    return praxiaError(400, "invalid_request_error", "invalid id");
  }
  if (!Number.isInteger(page) || page < 1 || page > 5000) {
    return praxiaError(400, "invalid_request_error", "invalid page");
  }
  try {
    const { bytes } = await renderCaseDocumentPage({
      caseId,
      cabinetId: identity.cabinetId,
      documentId,
      page,
      dataDir: options.dataDir,
      cases: ctx.cases,
    });
    return {
      ok: true,
      status: 200,
      bytes: { data: bytes, name: `page-${page}.png`, contentType: "image/png", cacheControl: "no-store" },
    };
  } catch (error) {
    return documentError(error);
  }
}

export async function handleRetryCaseDocument(
  caseId: string,
  documentId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<{ requeued: boolean }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };
  if (!isSafeCaseId(caseId) || !isSafeDocumentId(documentId)) {
    return praxiaError(400, "invalid_request_error", "invalid id");
  }
  try {
    const result = await retryCaseDocument({
      caseId,
      cabinetId: identity.cabinetId,
      documentId,
      dataDir: options.dataDir,
      cases: ctx.cases,
    });
    // Kick the worker to process the re-queued job (background, don't await).
    options.ingestionWorker?.processCase(caseId).catch(() => {});
    return { ok: true, status: 200, body: result };
  } catch (error) {
    return documentError(error);
  }
}

export async function handleDeleteCaseDocument(
  caseId: string,
  documentId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<{ removed: true }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;

  const identity = auth as { userId: number; cabinetId: string; isAdmin: boolean };
  if (!isSafeCaseId(caseId) || !isSafeDocumentId(documentId)) {
    return praxiaError(400, "invalid_request_error", "invalid id");
  }

  try {
    const service = options.documents?.remove;
    const args = {
      caseId,
      cabinetId: identity.cabinetId,
      documentId,
      dataDir: options.dataDir,
      cases: ctx.cases,
    };
    return {
      ok: true,
      status: 200,
      body: await (service ? service(args) : removeCaseDocument(args)),
    };
  } catch (error) {
    return documentError(error);
  }
}

async function logPieceChange(ctx: PraxiaHandlerContext, userId: number, caseId: string): Promise<void> {
  await ctx.audit.log({
    action_type: "config_change",
    user_id: userId,
    case_file_id: caseId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });
}

/** PATCH /v1/cases/:id/documents/:docId — numéro et/ou intitulé d'une pièce. */
export async function handleUpdatePiece(
  caseId: string,
  documentId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<CaseDocumentSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId) || !isSafeDocumentId(documentId)) {
    return praxiaError(400, "invalid_request_error", "invalid id");
  }
  const parsed = PieceUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const { pieceNumber, pieceLabel } = parsed.data;
  try {
    const manifest = await updateCaseDocumentManifest(options.dataDir, caseId, (current) => {
      assignMissingPieceNumbers(current);
      const entry = current.documents.find((d) => d.id === documentId);
      if (!entry) throw new Error("case document not found");
      if (pieceNumber !== undefined) {
        if (current.documents.some((d) => d.id !== documentId && d.pieceNumber === pieceNumber)) {
          throw new Error("piece number already used");
        }
        entry.pieceNumber = pieceNumber;
      }
      if (pieceLabel !== undefined) {
        const label = pieceLabel.trim();
        if (label) entry.pieceLabel = label;
        else delete entry.pieceLabel;
      }
    });
    await logPieceChange(ctx, identity.userId, caseId);
    const entry = manifest.documents.find((d) => d.id === documentId)!;
    return { ok: true, status: 200, body: documentToResponse(entry) };
  } catch (error) {
    if (error instanceof Error && error.message === "piece number already used") {
      return praxiaError(400, "invalid_request_error", "Ce numéro est déjà utilisé par une autre pièce.");
    }
    return documentError(error);
  }
}

/** PUT /v1/cases/:id/documents/order — renumérote 1..n selon l'ordre donné (permutation exacte des pièces). */
export async function handleReorderPieces(
  caseId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<CaseDocumentListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  const parsed = PieceReorderRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const { order } = parsed.data;
  try {
    const manifest = await updateCaseDocumentManifest(options.dataDir, caseId, (current) => {
      const ids = new Set(current.documents.map((d) => d.id));
      if (order.length !== ids.size || new Set(order).size !== order.length || !order.every((id) => ids.has(id))) {
        throw new Error("invalid piece order");
      }
      order.forEach((id, index) => {
        current.documents.find((d) => d.id === id)!.pieceNumber = index + 1;
      });
    });
    await logPieceChange(ctx, identity.userId, caseId);
    return { ok: true, status: 200, body: { data: manifest.documents.map(documentToResponse) } };
  } catch (error) {
    if (error instanceof Error && error.message === "invalid piece order") {
      return praxiaError(400, "invalid_request_error", "L'ordre doit contenir chaque pièce exactement une fois.");
    }
    return documentError(error);
  }
}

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

export async function handleCaseIngestionStatus(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: CaseDocumentHandlerOptions,
): Promise<PraxiaOutcome<CaseIngestionStatus>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;

  if (!isSafeCaseId(caseId)) {
    return praxiaError(400, "invalid_request_error", "invalid case id");
  }

  try {
    const manifest = await readCaseDocumentManifest(options.dataDir, caseId);
    const counts: CaseIngestionStatus = {
      total: manifest.documents.length,
      queued: 0,
      converting: 0,
      chunking: 0,
      indexing: 0,
      indexed: 0,
      failed: 0,
      cancelled: 0,
    };
    for (const doc of manifest.documents) {
      switch (doc.status) {
        case "queued": counts.queued++; break;
        case "converting": counts.converting++; break;
        case "chunking": counts.chunking++; break;
        case "indexing": counts.indexing++; break;
        case "indexed": counts.indexed++; break;
        case "failed": counts.failed++; break;
        case "cancelled": counts.cancelled++; break;
      }
    }
    return { ok: true, status: 200, body: counts };
  } catch {
    return { ok: true, status: 200, body: { total: 0, queued: 0, converting: 0, chunking: 0, indexing: 0, indexed: 0, failed: 0, cancelled: 0 } };
  }
}

function isSafeCaseId(caseId: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(caseId) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(caseId);
}

function isSafeDocumentId(documentId: string): boolean {
  return /^[a-f0-9]{64}$/i.test(documentId) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(documentId);
}

function documentError(error: unknown): PraxiaOutcome<never> {
  const message = error instanceof Error ? error.message : String(error);
  if (message === "case not found" || message === "case document not found") {
    return praxiaError(404, "not_found", message);
  }
  if (
    message.startsWith("unsupported document extension") ||
    message === "source path must be absolute" ||
    message === "symlink source paths are not allowed" ||
    message.startsWith("document exceeds 100MB cap") ||
    message === "invalid case document manifest"
  ) {
    return praxiaError(400, "invalid_request_error", message);
  }
  return praxiaError(500, "server_error", message);
}
