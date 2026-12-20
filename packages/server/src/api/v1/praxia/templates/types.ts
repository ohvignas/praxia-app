import { z } from "zod";

export const TEMPLATE_NAME_MAX = 120;
export const TEMPLATE_BODY_MAX = 50_000;

export const TEMPLATE_KINDS = ["courrier", "acte", "convention"] as const;
export const TemplateKind = z.enum(TEMPLATE_KINDS);
export type TemplateKind = z.infer<typeof TemplateKind>;

export const TemplateCreateRequest = z.object({
  name: z.string().trim().min(1).max(TEMPLATE_NAME_MAX),
  kind: TemplateKind,
  body: z.string().max(TEMPLATE_BODY_MAX),
});

export const TemplateUpdateRequest = z
  .object({
    name: z.string().trim().min(1).max(TEMPLATE_NAME_MAX).optional(),
    kind: TemplateKind.optional(),
    body: z.string().max(TEMPLATE_BODY_MAX).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "aucun champ à modifier");

export interface TemplateSummary {
  id: string;
  name: string;
  kind: TemplateKind;
  body: string;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export interface TemplateListResponse {
  data: TemplateSummary[];
}

export interface TemplateFillResponse {
  text: string;
  missing: string[];
}
