import type {
  LegalPackFreshness,
  InstalledLegalPackRecord,
  JurisdictionId,
  LegalSearchHit,
} from "@praxia/legal-knowledge";
import { JurisdictionIdSchema } from "@praxia/legal-knowledge";
import { z } from "zod";

export const LegalKnowledgeSearchRequest = z
  .object({
    jurisdiction_id: JurisdictionIdSchema,
    query: z.string().min(1).max(2_000),
  })
  .strict();

export type LegalKnowledgeSearchRequest = z.infer<typeof LegalKnowledgeSearchRequest>;

export interface LegalKnowledgeStatusResponse {
  selected_jurisdiction_id: JurisdictionId | null;
  installed: boolean;
  stale: boolean;
  freshness: LegalPackFreshness | null;
  pack: InstalledLegalPackRecord | null;
}

export interface LegalKnowledgeSearchResponse {
  data: LegalSearchHit[];
}
