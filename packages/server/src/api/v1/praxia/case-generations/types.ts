import { z } from "zod";

export const CASE_GENERATION_KINDS = ["synthesis", "strengths", "financial", "conclusions"] as const;
export const CaseGenerationKindSchema = z.enum(CASE_GENERATION_KINDS);
export type CaseGenerationKindValue = z.infer<typeof CaseGenerationKindSchema>;

/** Extrait maximal conservé par source : une référence, jamais la pièce. */
export const SOURCE_EXCERPT_MAX = 300;

const SourceSchema = z.object({
  n: z.number().int().min(0).max(10_000),
  type: z.enum(["document", "legal"]),
  label: z.string().max(500),
  documentId: z.string().max(200).optional(),
  page: z.string().max(50).optional(),
  url: z.string().max(2_000).optional(),
  // Coupé côté serveur à SOURCE_EXCERPT_MAX : le client peut envoyer plus long.
  snippet: z.string().max(20_000).transform((s) => s.slice(0, SOURCE_EXCERPT_MAX)),
});

export const CaseGenerationPutRequest = z.object({
  content: z.string().min(1).max(500_000),
  sources: z.array(SourceSchema).max(100).default([]),
  generated_at: z.string().datetime(),
});
export type CaseGenerationPutRequestBody = z.input<typeof CaseGenerationPutRequest>;

export interface CaseGenerationSummary {
  kind: CaseGenerationKindValue;
  content: string;
  sources: Array<z.infer<typeof SourceSchema>>;
  generated_at: string;
  updated_at: string;
}

export interface CaseGenerationListResponse {
  data: CaseGenerationSummary[];
}
