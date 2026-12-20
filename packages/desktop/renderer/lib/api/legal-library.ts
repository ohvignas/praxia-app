import { apiFetch } from "./client";

// ─── TOC ───────────────────────────────────────────────────────────────────

export interface LegalLibraryTocEntryDto {
  id: string;
  jurisdiction_id: string;
  source_id: string;
  source_kind: string;
  title: string;
  path: string[];
  parent_path: string[];
  depth: number;
  /** Present on leaf (article-level) entries; null on containers. */
  article_number?: string | null;
}

export interface LegalLibraryTocResponseDto {
  data: readonly LegalLibraryTocEntryDto[];
}

export async function getLegalLibraryToc(jurisdictionId: string): Promise<LegalLibraryTocResponseDto> {
  return apiFetch<LegalLibraryTocResponseDto>(`/v1/legal-library/${encodeURIComponent(jurisdictionId)}/toc`);
}

// ─── Lazy TOC (roots + children) ─────────────────────────────────────────────

export interface LegalLibraryTocLazyEntryDto {
  id: string;
  title: string;
  depth: number;
  source_id: string;
  source_kind: string;
  article_number: string | null;
  /** Opaque server-side key (NUL-separated). Send back verbatim as `parent`; never recompute. */
  path_key: string;
  has_children: boolean;
}

export interface LegalLibraryTocPageDto {
  data: LegalLibraryTocLazyEntryDto[];
  next_cursor: string | null;
}

export function getLegalLibraryTocRoots(
  jur: string,
  p: { limit?: number; cursor?: string } = {},
): Promise<LegalLibraryTocPageDto> {
  const q = new URLSearchParams({ limit: String(p.limit ?? 200), ...(p.cursor ? { cursor: p.cursor } : {}) });
  return apiFetch<LegalLibraryTocPageDto>(`/v1/legal-library/${encodeURIComponent(jur)}/toc/roots?${q}`);
}

export function getLegalLibraryTocChildren(
  jur: string,
  parentKey: string,
  p: { limit?: number; cursor?: string } = {},
): Promise<LegalLibraryTocPageDto> {
  // URLSearchParams percent-encodes the opaque NUL-separated parentKey so it round-trips intact.
  const q = new URLSearchParams({
    parent: parentKey,
    limit: String(p.limit ?? 200),
    ...(p.cursor ? { cursor: p.cursor } : {}),
  });
  return apiFetch<LegalLibraryTocPageDto>(`/v1/legal-library/${encodeURIComponent(jur)}/toc/children?${q}`);
}

// ─── Search ──────────────────────────────────────────────────────────────────

/** Mirrors the server's `LegalSearchHit` (camelCase, returned verbatim by /search). */
export interface LegalSearchHitDto {
  id: string;
  /** Document parent du chunk : à utiliser pour ouvrir l'article (l'`id` est l'id du chunk). */
  documentId?: string | null;
  title: string;
  sourceId: string;
  jurisdictionId: string;
  citation: string;
  url: string;
  text: string;
  score: number;
  /** Bibliothèque en ligne : référence exacte reconnue par le serveur (trouvée par sa citation seule). */
  exactReference?: boolean;
  /** Bibliothèque en ligne : mention de période (version hors vigueur à la date demandée), hors de l'extrait. */
  notice?: string;
}

/** Optional facet filters; mirror the server's `source_kind`/`code_title`/date query params. */
export interface LegalSearchFilters {
  /** One or more source kinds (repeated `source_kind` params on the wire). */
  sourceKinds?: readonly string[];
  codeTitle?: string;
  /** YYYY-MM-DD. */
  fromDate?: string;
  toDate?: string;
}

export function searchLegalLibrary(
  jur: string,
  q: string,
  limit = 30,
  filters?: LegalSearchFilters,
  /** Pour borner la recherche dans le temps (`signal`). */
  init?: RequestInit,
): Promise<{ data: LegalSearchHitDto[]; notice?: string }> {
  const params = new URLSearchParams({ q, limit: String(limit) });
  for (const kind of filters?.sourceKinds ?? []) params.append("source_kind", kind);
  if (filters?.codeTitle) params.set("code_title", filters.codeTitle);
  if (filters?.fromDate) params.set("from_date", filters.fromDate);
  if (filters?.toDate) params.set("to_date", filters.toDate);
  return apiFetch<{ data: LegalSearchHitDto[]; notice?: string }>(`/v1/legal-library/${encodeURIComponent(jur)}/search?${params}`, init);
}

// ─── Décisions qui citent un article (bibliothèque en ligne) ─────────────────

/** Ce que le serveur juridique annonce : « décisions qui citent cet article » utile (index ET visas de décisions). */
export function getLegalLibraryCapabilities(jurisdictionId: string): Promise<{ data: { citingDecisions: boolean } }> {
  return apiFetch<{ data: { citingDecisions: boolean } }>(`/v1/legal-library/${encodeURIComponent(jurisdictionId)}/capabilities`);
}

export interface CitingDecisionDto {
  id: string;
  citation: string;
}

/** Décisions qui citent ce document. Seul l'identifiant public du document part vers le serveur juridique. */
export function getCitingDecisions(
  jurisdictionId: string,
  documentId: string,
): Promise<{ data: CitingDecisionDto[]; truncated: boolean }> {
  return apiFetch<{ data: CitingDecisionDto[]; truncated: boolean }>(
    `/v1/legal-library/${encodeURIComponent(jurisdictionId)}/documents/${encodeURIComponent(documentId)}/citations`,
  );
}

// ─── Document ──────────────────────────────────────────────────────────────

export interface LegalLibraryDocumentDto {
  id: string;
  jurisdiction_id: string;
  source_id: string;
  /** `null` pour un document de la bibliothèque en ligne (classification non rendue par le serveur). */
  source_kind: string | null;
  title: string;
  citation: string;
  url: string;
  effective_date: string | null;
  updated_at: string;
  code_title: string | null;
  article_number: string | null;
  decision_number: string | null;
  parent_path: string[];
  text: string;
  /** Bibliothèque en ligne seulement : mention d'état de la version (« abrogé le … »), `null` si elle est en vigueur. */
  notice?: string | null;
}

export interface LegalLibraryDocumentResponseDto {
  document: LegalLibraryDocumentDto;
}

export async function getLegalLibraryDocument(
  jurisdictionId: string,
  documentId: string,
): Promise<LegalLibraryDocumentResponseDto> {
  return apiFetch<LegalLibraryDocumentResponseDto>(
    `/v1/legal-library/${encodeURIComponent(jurisdictionId)}/documents/${encodeURIComponent(documentId)}`,
  );
}

// ─── Stats ─────────────────────────────────────────────────────────────────

/** Stats du pack (sidecar serveur library-stats.v1.json), snake_case sur le fil. */
export interface LegalLibraryStatsDto {
  pack_version: string;
  computed_at: string;
  total_documents: number;
  documents_by_source_kind: Record<string, number>;
}

export function getLegalLibraryStats(jur: string): Promise<{ data: LegalLibraryStatsDto }> {
  return apiFetch<{ data: LegalLibraryStatsDto }>(
    `/v1/legal-library/${encodeURIComponent(jur)}/stats`,
  );
}

// ─── Status ────────────────────────────────────────────────────────────────

export interface LegalPackFreshnessDto {
  status: "fresh" | "stale" | "unknown";
  sourceId: string | null;
  /** ISO date string — the most recent time this pack's source was checked. */
  checkedAt: string | null;
  ageHours: number | null;
  maxAgeHours: number | null;
  reason: string;
}

/** Couverture du pack : libellé + types de sources présents (mirroir LegalPackCoverage). */
export interface LegalPackCoverageDto {
  label: string;
  canonicalNotice: string;
  jurisdictions: string[];
  sourceKinds: string[];
}

/** Enregistrement d'installation (sous-ensemble exposé : version + couverture). */
export interface LegalPackRecordDto {
  version: string;
  installedAt?: string;
  coverage?: LegalPackCoverageDto;
}

export interface LegalLibraryStatusPackDto {
  jurisdiction_id: string;
  installed: true;
  stale: boolean;
  freshness: LegalPackFreshnessDto | null;
  coverage?: LegalPackCoverageDto | null;
  pack?: LegalPackRecordDto;
  /**
   * Paliers additionnels dont le search.sqlite est encore en cours de téléchargement.
   * Absent quand tous les paliers sont prêts. Ex: ["case_law"].
   */
  pendingTiers?: string[];
}

export interface LegalLibraryStatusDto {
  packs: readonly LegalLibraryStatusPackDto[];
  /** Juridictions dont la recherche et la lecture passent par le serveur juridique en ligne (aucun pack requis). */
  online?: readonly string[];
}

export async function getLegalLibraryStatus(): Promise<LegalLibraryStatusDto> {
  return apiFetch<LegalLibraryStatusDto>("/v1/legal-library/status");
}
