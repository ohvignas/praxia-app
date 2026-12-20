import type {
  InstalledLegalPackRecord,
  JurisdictionId,
  LegalPackCoverage,
  LegalPackFreshness,
  LegalSearchHit,
  LegalSourceKind,
} from "@praxia/legal-knowledge";
import { LegalSourceKindSchema } from "@praxia/legal-knowledge";
import { z } from "zod";

const CanonicalDateSchema = z
  .string()
  .refine((value) => isCanonicalDate(value), "Expected date YYYY-MM-DD");

export const LegalLibrarySearchQuery = z
  .object({
    q: z.string().min(1).max(2_000),
    limit: z.coerce.number().int().positive().max(100).optional(),
    source_kind: z.union([LegalSourceKindSchema, z.array(LegalSourceKindSchema)]).optional(),
    code_title: z.string().min(1).optional(),
    from_date: CanonicalDateSchema.optional(),
    to_date: CanonicalDateSchema.optional(),
  })
  .strict();

export const LegalLibrarySelectionContextRequest = z
  .object({
    document_id: z.string().min(1),
    selected_text: z.string().trim().min(1).max(8_000),
  })
  .strict();

export type LegalLibrarySearchQuery = z.infer<typeof LegalLibrarySearchQuery>;
export type LegalLibrarySelectionContextRequest = z.infer<
  typeof LegalLibrarySelectionContextRequest
>;
export type LegalLibraryStatusPackRecord = Omit<InstalledLegalPackRecord, "activeDir">;

export interface LegalLibraryStatusPack {
  jurisdiction_id: JurisdictionId;
  installed: true;
  stale: boolean;
  freshness: LegalPackFreshness | null;
  coverage: LegalPackCoverage | null;
  pack: LegalLibraryStatusPackRecord;
  /**
   * Paliers additionnels dont le search.sqlite n'est pas encore présent sur disque
   * (encore en cours de téléchargement). Ex: ["case_law"]. Absent = aucun palier pending.
   */
  pendingTiers?: LegalSourceKind[];
}

export interface LegalLibraryStatusResponse {
  packs: LegalLibraryStatusPack[];
}

export interface LegalLibraryTocResponse {
  data: LegalLibraryTocEntryResponse[];
}

export interface LegalLibraryTocEntryResponse {
  id: string;
  jurisdiction_id: JurisdictionId;
  source_id: string;
  source_kind: LegalSourceKind;
  title: string;
  path: string[];
  parent_path: string[];
  depth: number;
  article_number: string | null;
}

export interface LegalLibraryTocLazyEntryResponse {
  id: string;
  title: string;
  depth: number;
  source_id: string;
  source_kind: string;
  article_number: string | null;
  path_key: string;
  has_children: boolean;
}

export interface LegalLibraryTocPageResponse {
  data: LegalLibraryTocLazyEntryResponse[];
  next_cursor: string | null;
}

export interface LegalLibraryDocumentResponse {
  document: LegalLibraryDocumentItem;
}

export interface LegalLibraryDocumentItem {
  id: string;
  jurisdiction_id: JurisdictionId;
  source_id: string;
  source_kind: LegalSourceKind;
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
}

export interface LegalLibrarySearchResponse {
  data: LegalSearchHit[];
}

/** Stats du pack (sidecar library-stats.v1.json) : documents par famille de sources. */
export interface LegalLibraryStatsResponse {
  data: {
    pack_version: string;
    computed_at: string;
    total_documents: number;
    documents_by_source_kind: Record<string, number>;
  };
}

export interface LegalLibrarySelectionContextResponse {
  context: {
    document_id: string;
    citation: string;
    url: string;
    selected_text: string;
    text: string;
  };
}

function isCanonicalDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}
