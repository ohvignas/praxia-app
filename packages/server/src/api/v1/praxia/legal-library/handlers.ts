import {
  assessLegalPackFreshness,
  findLegalLibraryDocument,
  getLegalLibraryCoverage,
  listInstalledLegalPacks,
  readLegalLibraryStats,
  readLegalLibraryToc,
  readLegalLibraryTocChildren,
  readLegalLibraryTocRoots,
  searchLegalLibrary,
  type InstalledLegalPackRecord,
  type JurisdictionId,
  type LegalLibraryDocument,
  type LegalLibraryTocEntry,
  type LegalSourceKind,
  type TocLiteEntry,
} from "@praxia/legal-knowledge";

import { praxiaError, type PraxiaOutcome } from "../context.js";
import type { TextReranker } from "../rerank/text-reranker.js";
import { LEGAL_RERANK_CANDIDATES, rerankLegalHits } from "./rerank-legal-hits.js";
import type {
  LegalLibraryDocumentItem,
  LegalLibraryDocumentResponse,
  LegalLibrarySearchResponse,
  LegalLibrarySelectionContextRequest,
  LegalLibrarySelectionContextResponse,
  LegalLibraryStatsResponse,
  LegalLibraryStatusPackRecord,
  LegalLibraryStatusResponse,
  LegalLibraryTocEntryResponse,
  LegalLibraryTocLazyEntryResponse,
  LegalLibraryTocPageResponse,
  LegalLibraryTocResponse,
} from "./types.js";

export async function handleGetLegalLibraryStatus(input: {
  dataRoot: string;
  now?: Date;
}): Promise<PraxiaOutcome<LegalLibraryStatusResponse>> {
  const installed = await listInstalledLegalPacks(input.dataRoot);

  const packs = await Promise.all(
    installed.map(async (pack) => {
      const freshness = assessLegalPackFreshness({
        jurisdictionId: pack.jurisdictionId,
        sourceSnapshot: pack.sourceSnapshot,
        ...(input.now ? { now: input.now } : {}),
      });
      // Résolution asynchrone de la couverture par palier (best-effort — une erreur
      // de lecture du manifeste ne doit pas casser l'endpoint de statut entier).
      const coverage = await getLegalLibraryCoverage(pack.activeDir).catch(() => null);
      const pendingTiers = coverage && coverage.pending.length > 0 ? coverage.pending : undefined;
      return {
        jurisdiction_id: pack.jurisdictionId,
        installed: true as const,
        stale: freshness.status === "stale",
        freshness,
        coverage: pack.coverage ?? null,
        pack: toStatusPackRecord(pack),
        ...(pendingTiers !== undefined ? { pendingTiers } : {}),
      };
    }),
  );

  return { ok: true, status: 200, body: { packs } };
}

export async function handleGetLegalLibraryToc(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
}): Promise<PraxiaOutcome<LegalLibraryTocResponse>> {
  const pack = await requireInstalledPack(input.dataRoot, input.jurisdictionId);
  if (pack === null) return legalPackNotInstalled();

  return {
    ok: true,
    status: 200,
    body: { data: (await readLegalLibraryToc(pack.activeDir)).map(toTocEntryResponse) },
  };
}

export async function handleGetLegalLibraryTocRoots(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
  limit: number;
  cursor?: string;
}): Promise<PraxiaOutcome<LegalLibraryTocPageResponse>> {
  const pack = await requireInstalledPack(input.dataRoot, input.jurisdictionId);
  if (pack === null) return legalPackNotInstalled();

  const page = await readLegalLibraryTocRoots(pack.activeDir, {
    limit: input.limit,
    ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
  });
  return {
    ok: true,
    status: 200,
    body: { data: page.entries.map(toLazyTocEntryResponse), next_cursor: page.nextCursor },
  };
}

export async function handleGetLegalLibraryTocChildren(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
  parentKey: string;
  limit: number;
  cursor?: string;
}): Promise<PraxiaOutcome<LegalLibraryTocPageResponse>> {
  const pack = await requireInstalledPack(input.dataRoot, input.jurisdictionId);
  if (pack === null) return legalPackNotInstalled();

  const page = await readLegalLibraryTocChildren(pack.activeDir, {
    parentKey: input.parentKey,
    limit: input.limit,
    ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
  });
  return {
    ok: true,
    status: 200,
    body: { data: page.entries.map(toLazyTocEntryResponse), next_cursor: page.nextCursor },
  };
}

export async function handleGetLegalLibraryStats(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
}): Promise<PraxiaOutcome<LegalLibraryStatsResponse>> {
  const pack = await requireInstalledPack(input.dataRoot, input.jurisdictionId);
  if (pack === null) return legalPackNotInstalled();

  const stats = await readLegalLibraryStats(pack.activeDir);
  // Sidecar pas encore calculé (warmup en cours) : 404 doux, le client dégrade.
  if (stats === null) return praxiaError(404, "stats_pending", "legal library stats not computed yet");

  return {
    ok: true,
    status: 200,
    body: {
      data: {
        pack_version: stats.packVersion,
        computed_at: stats.computedAt,
        total_documents: stats.totalDocuments,
        documents_by_source_kind: stats.documentsBySourceKind,
      },
    },
  };
}

export async function handleGetLegalLibraryDocument(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
  documentId: string;
}): Promise<PraxiaOutcome<LegalLibraryDocumentResponse>> {
  const pack = await requireInstalledPack(input.dataRoot, input.jurisdictionId);
  if (pack === null) return legalPackNotInstalled();

  const document = await findLegalLibraryDocument({
    packDir: pack.activeDir,
    documentId: input.documentId,
  });
  if (document === null) return praxiaError(404, "not_found", "legal document not found");

  return { ok: true, status: 200, body: { document: toDocumentResponse(document) } };
}

export async function handleSearchLegalLibrary(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
  query: string;
  limit?: number;
  filters?: {
    sourceKinds?: LegalSourceKind[];
    codeTitle?: string;
    fromDate?: string;
    toDate?: string;
  };
  reranker?: TextReranker;
  // Recherche dense (vec0 + domaine + HyDE) — mêmes gains que pour l'agent. Absente
  // → FTS-only (comportement historique). Injectée par la route (createLegalDenseSearch).
  denseSearch?: Parameters<typeof searchLegalLibrary>[0]["denseSearch"];
}): Promise<PraxiaOutcome<LegalLibrarySearchResponse>> {
  const pack = await requireInstalledPack(input.dataRoot, input.jurisdictionId);
  if (pack === null) return legalPackNotInstalled();

  const limit = input.limit ?? 20;
  let data: Awaited<ReturnType<typeof searchLegalLibrary>>;
  try {
    data = await searchLegalLibrary({
      packDir: pack.activeDir,
      query: input.query,
      // Avec reranker : fenêtre élargie de candidats, retaillée à `limit` après rerank.
      limit: input.reranker ? Math.max(limit, LEGAL_RERANK_CANDIDATES) : limit,
      ...(input.filters ? { filters: input.filters } : {}),
      ...(input.denseSearch ? { denseSearch: input.denseSearch } : {}),
    });
  } catch (error) {
    if (isKnownLegalSearchValidationError(error)) {
      return praxiaError(400, "invalid_request_error", error.message);
    }
    throw error;
  }

  const reranked = await rerankLegalHits(input.reranker, input.query, data, limit);

  return {
    ok: true,
    status: 200,
    body: { data: reranked },
  };
}

export async function handleCreateLegalLibrarySelectionContext(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
  request: LegalLibrarySelectionContextRequest;
}): Promise<PraxiaOutcome<LegalLibrarySelectionContextResponse>> {
  const pack = await requireInstalledPack(input.dataRoot, input.jurisdictionId);
  if (pack === null) return legalPackNotInstalled();

  const document = await findLegalLibraryDocument({
    packDir: pack.activeDir,
    documentId: input.request.document_id,
  });
  if (document === null) return praxiaError(404, "not_found", "legal document not found");

  const selectedText = input.request.selected_text?.trim();
  if (!selectedText) {
    return praxiaError(400, "invalid_request_error", "selected_text is required");
  }
  if (!document.text.includes(selectedText)) {
    return praxiaError(400, "invalid_request_error", "selected text not found in legal document");
  }

  return {
    ok: true,
    status: 200,
    body: {
      context: {
        document_id: document.id,
        citation: document.citation,
        url: document.url,
        selected_text: selectedText,
        text: selectedText,
      },
    },
  };
}

async function requireInstalledPack(
  dataRoot: string,
  jurisdictionId: JurisdictionId,
): Promise<InstalledLegalPackRecord | null> {
  const installed = await listInstalledLegalPacks(dataRoot);
  return installed.find((entry) => entry.jurisdictionId === jurisdictionId) ?? null;
}

function legalPackNotInstalled(): PraxiaOutcome<never> {
  return praxiaError(404, "not_found", "legal pack not installed");
}

function toStatusPackRecord(pack: InstalledLegalPackRecord): LegalLibraryStatusPackRecord {
  return {
    packId: pack.packId,
    jurisdictionId: pack.jurisdictionId,
    version: pack.version,
    installedAt: pack.installedAt,
    previousVersion: pack.previousVersion,
    ...(pack.generatedAt !== undefined ? { generatedAt: pack.generatedAt } : {}),
    ...(pack.coverage !== undefined ? { coverage: pack.coverage } : {}),
    ...(pack.sourceSnapshot !== undefined ? { sourceSnapshot: pack.sourceSnapshot } : {}),
  };
}

function toTocEntryResponse(entry: LegalLibraryTocEntry): LegalLibraryTocEntryResponse {
  return {
    id: entry.id,
    jurisdiction_id: entry.jurisdictionId,
    source_id: entry.sourceId,
    source_kind: entry.sourceKind,
    title: entry.title,
    path: entry.path,
    parent_path: entry.parentPath,
    depth: entry.depth,
    article_number: entry.articleNumber ?? null,
  };
}

function toLazyTocEntryResponse(entry: TocLiteEntry): LegalLibraryTocLazyEntryResponse {
  return {
    id: entry.id,
    title: entry.title,
    depth: entry.depth,
    source_id: entry.sourceId,
    source_kind: entry.sourceKind,
    article_number: entry.articleNumber,
    path_key: entry.pathKey,
    has_children: entry.hasChildren,
  };
}

function toDocumentResponse(document: LegalLibraryDocument): LegalLibraryDocumentItem {
  return {
    id: document.id,
    jurisdiction_id: document.jurisdictionId,
    source_id: document.sourceId,
    source_kind: document.sourceKind,
    title: document.title,
    citation: document.citation,
    url: document.url,
    effective_date: document.effectiveDate,
    updated_at: document.updatedAt,
    code_title: document.codeTitle,
    article_number: document.articleNumber,
    decision_number: document.decisionNumber,
    parent_path: document.parentPath,
    text: document.text,
  };
}

function isKnownLegalSearchValidationError(error: unknown): error is Error {
  return (
    error instanceof Error &&
    (error.message === "fromDate must be YYYY-MM-DD" ||
      error.message === "toDate must be YYYY-MM-DD" ||
      error.message === "limit must be a positive integer" ||
      error.message.includes("legal chunk effectiveDate must be YYYY-MM-DD"))
  );
}
